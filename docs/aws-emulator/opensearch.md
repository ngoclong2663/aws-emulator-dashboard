# OpenSearch (and Elasticsearch) in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-01) in Docker on macOS, with the AWS CLI v2, curl, the official JavaScript clients and Terraform (provider 5.x). The same search probes ran on a real **OpenSearch 2.19.3** container, to know what is right. **1.0.961**, the newest LTS that day, was tested in a separate container: see §7. Everything here is **measured** by our own probes, unless it says otherwise.

## 1. In short
**Yes for infrastructure, no for search.**

| You want to | Use the emulator? |
|---|---|
| Check that your Terraform, IAM and app configuration create and find a domain | **Yes** |
| Store JSON documents, get them by ID, filter on exact values | Yes, for simple tests |
| Test search: relevance, fuzzy, vectors, most aggregations | **No. Some answers are wrong without any error** |
| Develop an app with search | **No.** Run a real OpenSearch container (§8) |

The emulator has no OpenSearch inside. It answers the search API with an imitation written for it.

- **Fidelity (1.0.635):** OpenSearch 390 of 463 checks pass (**84%**), Serverless 133 of 142 (**94%**), Ingestion 22 of 28 (79%), the older Elasticsearch API 12 of 19 (63%). These checks are of the AWS API (domains, collections), which says nothing about search.

## 2. Domains
| | |
|---|---|
| Create | Active after about 6 s. `list-versions` offers OpenSearch 1.0 to 3.7 and Elasticsearch 1.5 to 7.10 |
| Endpoint | `127.0.0.1:<random port>`, HTTPS, signed by the emulator's `ca.pem` |
| Reachable from your machine | **No**: the port is inside the container. Run your client in a container with `--network container:aws-emulator-9297` |
| Exception: the older API (`aws es create-elasticsearch-domain`) | `127.0.0.1:9297/_aws/es-2015-01-01/<name>`: on the published port, so **your machine reaches it** |
| Change of instance type and count, upgrade to 3.1 | In a few seconds; the endpoint and the data stay |
| Password (fine-grained access control) | Enforced: 401 without it or with a wrong one. Never returned |
| Access policy | Enforced for a `Deny`: 403. Without a policy, unsigned requests are answered |
| Delete | The endpoint and the data are gone |
| Memory | Little: about 12 domains and 20,000 small documents took the emulator from 196 to 269 MiB |

**Accepted, where AWS refuses:** creating a domain that exists, a 99,999 GiB volume.

### In a VPC
- The endpoint is `vpc-…us-east-1.es.amazonaws.com`, **an Amazon address**. Nothing answers it here. Don't point an app with real passwords at it.
- **1.0.635 doesn't protect the network:** the subnet, security group and VPC of an active domain can be deleted. The console doesn't know about domains, and says so in its delete dialog.

### Serverless
A collection needs its encryption policy, as on AWS, is active within 4 s, and answers on a local port.

## 3. Search: what works
Indices, mappings (types checked, conflicts refused, `dynamic: strict`), analyzers (`_analyze`, stemming, accents), aliases, index templates, ingest pipelines (`set`), get, index, update with `doc`, upsert, `_bulk`, `_delete_by_query`, optimistic concurrency, `_count`, sort, `from`/`size`, `search_after`, highlight, `_cat/indices`, `_cluster/health`.

Queries: `match`, `match_phrase`, `multi_match`, `term`, `terms`, `ids`, `range`, `exists`, `bool`, `query_string`, `match_all`. Aggregations: `terms` (with sub-aggregations), `avg`, `min`, `max`, `sum`, `stats`, `value_count`.

## 4. Search: wrong, without an error
Each line was compared with the real OpenSearch. These are the dangerous ones: a test passes or fails for the wrong reason.

| Request | Real | Emulator |
|---|---|---|
| Any scored query | Best match first | **Every score is 1.0**, in insertion order: there is no relevance |
| `match` with `operator: and` | Documents with all words | Documents with **any** word |
| `minimum_should_match` | Applied | Ignored, in `match` and in `bool` |
| `bool` with `must` and `should` | `should` only ranks | `should` **filters documents out** |
| `boost` | Ranks | Ignored |
| `fuzziness` | Finds "numbr" | Finds nothing |
| `post_filter`, `min_score` | Applied | Ignored |
| `suggest` | In the answer | Missing from the answer |
| A vector of the wrong size | Refused | Stored |
| A document just written, without `refresh` | Not found yet | Found at once: hides a missing refresh |

`_source` filtering and `fields` are ignored too: whole documents come back.

## 5. Search: refused
- **Queries:** `knn` (so no vector search), `nested`, `geo_distance`, `wildcard`, `prefix`, `regexp`, `fuzzy`, `match_phrase_prefix`, `simple_query_string`, `constant_score`, `function_score`, `script_score`, date math.
- **Aggregations:** `date_histogram`, `histogram`, `range`, `date_range`, `cardinality`, `percentiles`, `filter(s)`, `nested`, `composite`, `top_hits`, `missing`, `global`, `extended_stats`, `bucket_sort`.
- **APIs:** `_mget`, `_msearch`, scroll, point in time, `_reindex`, `_update_by_query`, scripts, data streams, rollover, close/open, `_stats`, SQL, ISM, the security API. **There is no OpenSearch Dashboards.**

## 6. Limits
| | |
|---|---|
| Documents in an index | 10,000 |
| Indices in a domain | 100 |
| Actions in one `_bulk` | 10,000 |
| Request body | 17 MB is refused (413) |

| Client | Result |
|---|---|
| `@opensearch-project/opensearch` | Works for what §3 lists. The scroll and `msearch` helpers fail |
| `@elastic/elasticsearch` 8 and 7 | **Don't work**: they check that the server is Elasticsearch, and refuse this one |

### Terraform
`aws_opensearch_domain` applies, with and without a VPC, changes in place, and shows no drift. **Creating takes 10 minutes and destroying 10 more**, whatever the emulator does: the provider waits before it checks. Domains made together wait together. Don't put a domain in a stack you apply often.

## 7. 1.0.961
The search answers are the same, line by line. Better: a domain in a VPC has a network interface, so **its subnet, security group and VPC can't be deleted**. An unsigned request to an Elasticsearch domain is refused (403).

## 8. For an app: a real container
```bash
docker run -d --name opensearch --memory=1300m -p 127.0.0.1:9200:9200 \
  -e discovery.type=single-node -e DISABLE_SECURITY_PLUGIN=true -e DISABLE_INSTALL_DEMO_CONFIG=true \
  -e OPENSEARCH_JAVA_OPTS="-Xms512m -Xmx512m" opensearchproject/opensearch:2.19.3
```
Up after about 6 s, **916 MiB of memory** after our probes, 1.95 GB on disk. It gave the right answer to everything in §4, and has what §5 lists except two things: the security API (the plugin is off here) and Dashboards (another image). Your machine reaches it at `http://127.0.0.1:9200`. Security is off, so publish it on `127.0.0.1` only. Stop it when you don't search: `docker stop opensearch`.

## Sources
- Our probes, 2026-12-01
- [What is AWS Emulator](https://docs.aws.amazon.com/emulator/latest/userguide/what-is-service.html) and [its fidelity](https://docs.aws.amazon.com/emulator/latest/userguide/fidelity.html): nothing specific to OpenSearch
- [AWS Emulator releases](https://github.com/aws/aws-emulator/releases) (fidelity scores)
- [OpenSearch Docker image](https://github.com/opensearch-project/opensearch-build/blob/main/docker/release/README.md)
