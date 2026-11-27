# AWS Emulator (local Docker)

AWS doesn't publish a prebuilt image, so we build one from the official Linux package.

The simplest way is from the repository root: `make emulator` (or `make web`, which also starts the console). The commands below do the same by hand.

```bash
# Build once (Apple silicon / Arm is the default; use x86_64 on Intel or AMD)
docker build -t aws-emulator .                       # Arm
docker build -t aws-emulator --build-arg ARCH=x86_64 .  # Intel/AMD

# Start (Ctrl+C stops it, and all emulated resources are lost)
./run.sh          # port 9297
./run.sh 9300     # another port, e.g. a second Region
DETACH=1 ./run.sh # in the background (stop: docker stop aws-emulator-9297)

# Health check
curl --cacert ~/.aws/emulator/9297/ca.pem https://127.0.0.1:9297/__admin/health
```

`run.sh` turns telemetry off. Remove `--telemetry off` if you want to send anonymous usage data to AWS.

Each start generates new access keys and a new certificate in `~/.aws/emulator/<port>/`. The dashboard reads them from there.

Source: [Getting started with Docker](https://docs.aws.amazon.com/emulator/latest/userguide/getting-started-docker.html)
