// A small Go backend: orders in PostgreSQL, a counter in Redis, settings from SSM and Secrets Manager.
//
// Settings are read as on AWS: SSM parameters under APP_CONFIG_PREFIX, and the database password from the
// secret they name. Locally, AWS_ENDPOINT_URL, AWS_CA_BUNDLE and AWS_SHARED_CREDENTIALS_FILE point the SDK
// at the emulator; on AWS they are not set. `migrate` runs the migrations; `serve` runs on port 18000.
package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/secretsmanager"
	"github.com/aws/aws-sdk-go-v2/service/ssm"
	"github.com/golang-migrate/migrate/v4"
	_ "github.com/golang-migrate/migrate/v4/database/pgx/v5"
	"github.com/golang-migrate/migrate/v4/source/iofs"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

//go:embed migrations/*.sql
var migrations embed.FS

// Each sample has its own schema in the shared database, so that switching stacks keeps their tables apart.
const schema = "go"

type settings struct {
	dbHost, dbPort, dbName, dbUser, dbPassword, cacheURL string
}

func load(ctx context.Context) (settings, error) {
	cfg, err := config.LoadDefaultConfig(ctx)
	if err != nil {
		return settings{}, err
	}
	prefix := strings.TrimRight(env("APP_CONFIG_PREFIX", "/tf-demo"), "/")
	params := map[string]string{}
	pages := ssm.NewGetParametersByPathPaginator(ssm.NewFromConfig(cfg), &ssm.GetParametersByPathInput{Path: aws.String(prefix), Recursive: aws.Bool(true)})
	for pages.HasMorePages() {
		page, err := pages.NextPage(ctx)
		if err != nil {
			return settings{}, fmt.Errorf("reading %s from SSM: %w", prefix, err)
		}
		for _, p := range page.Parameters {
			params[strings.TrimPrefix(aws.ToString(p.Name), prefix+"/")] = aws.ToString(p.Value)
		}
	}
	out, err := secretsmanager.NewFromConfig(cfg).GetSecretValue(ctx, &secretsmanager.GetSecretValueInput{SecretId: aws.String(params["db/secret-arn"])})
	if err != nil {
		return settings{}, fmt.Errorf("reading the database secret: %w", err)
	}
	var secret struct{ Username, Password string }
	if err := json.Unmarshal([]byte(aws.ToString(out.SecretString)), &secret); err != nil {
		return settings{}, err
	}
	return settings{params["db/host"], params["db/port"], params["db/name"], secret.Username, secret.Password, params["cache/url"]}, nil
}

func (s settings) url(scheme string, query url.Values) string {
	u := url.URL{Scheme: scheme, User: url.UserPassword(s.dbUser, s.dbPassword), Host: s.dbHost + ":" + s.dbPort, Path: "/" + s.dbName, RawQuery: query.Encode()}
	return u.String()
}

// What may be shown: no password.
func (s settings) public() map[string]string {
	return map[string]string{"db": s.dbHost + ":" + s.dbPort + "/" + s.dbName, "db_user": s.dbUser, "cache": s.cacheURL}
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func runMigrations(ctx context.Context, s settings) error {
	pool, err := pgxpool.New(ctx, s.url("postgres", url.Values{"sslmode": {"prefer"}}))
	if err != nil {
		return err
	}
	_, err = pool.Exec(ctx, `CREATE SCHEMA IF NOT EXISTS "`+schema+`"`)
	pool.Close()
	if err != nil {
		return err
	}
	source, err := iofs.New(migrations, "migrations")
	if err != nil {
		return err
	}
	m, err := migrate.NewWithSourceInstance("iofs", source, s.url("pgx5", url.Values{"sslmode": {"prefer"}, "search_path": {schema}}))
	if err != nil {
		return err
	}
	if err := m.Up(); err != nil && !errors.Is(err, migrate.ErrNoChange) {
		return err
	}
	log.Println("migrations are up to date")
	return nil
}

type order struct {
	ID        int64     `json:"id"`
	Item      string    `json:"item"`
	CreatedAt time.Time `json:"created_at"`
}

func serve(ctx context.Context, s settings) error {
	db, err := pgxpool.New(ctx, s.url("postgres", url.Values{"sslmode": {"prefer"}, "search_path": {schema}}))
	if err != nil {
		return err
	}
	opts, err := redis.ParseURL(s.cacheURL)
	if err != nil {
		return err
	}
	cache := redis.NewClient(opts)
	write := func(w http.ResponseWriter, status int, v any) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(v)
	}
	fail := func(w http.ResponseWriter, err error) { write(w, http.StatusInternalServerError, map[string]string{"error": err.Error()}) }

	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		var version string
		if err := db.QueryRow(r.Context(), "select version()").Scan(&version); err != nil {
			fail(w, err)
			return
		}
		pong := cache.Ping(r.Context()).Err() == nil
		write(w, http.StatusOK, map[string]any{"stack": "go", "db": strings.Split(version, ",")[0], "cache": pong, "settings": s.public()})
	})
	mux.HandleFunc("POST /orders", func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Item string }
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Item == "" {
			write(w, http.StatusBadRequest, map[string]string{"error": "send {\"item\": \"...\"}"})
			return
		}
		var o order
		err := db.QueryRow(r.Context(), "insert into orders (item) values ($1) returning id, item, created_at", in.Item).Scan(&o.ID, &o.Item, &o.CreatedAt)
		if err != nil {
			fail(w, err)
			return
		}
		write(w, http.StatusCreated, o)
	})
	mux.HandleFunc("GET /orders", func(w http.ResponseWriter, r *http.Request) {
		reads, err := cache.Incr(r.Context(), "orders:reads").Result()
		if err != nil {
			fail(w, err)
			return
		}
		rows, err := db.Query(r.Context(), "select id, item, created_at from orders order by id")
		if err != nil {
			fail(w, err)
			return
		}
		defer rows.Close()
		orders := []order{}
		for rows.Next() {
			var o order
			if err := rows.Scan(&o.ID, &o.Item, &o.CreatedAt); err != nil {
				fail(w, err)
				return
			}
			orders = append(orders, o)
		}
		write(w, http.StatusOK, map[string]any{"orders": orders, "reads": reads})
	})
	log.Println("listening on :18000")
	return http.ListenAndServe(":18000", mux)
}

func main() {
	ctx := context.Background()
	s, err := load(ctx)
	if err != nil {
		log.Fatal(err)
	}
	command := "serve"
	if len(os.Args) > 1 {
		command = os.Args[1]
	}
	switch command {
	case "migrate":
		err = runMigrations(ctx, s)
	case "serve":
		err = serve(ctx, s)
	default:
		err = fmt.Errorf("unknown command %q: use migrate or serve", command)
	}
	if err != nil {
		log.Fatal(err)
	}
}
