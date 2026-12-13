# Show the available development commands.
default:
    @just --list

# Start the local stack using an env file (default: .env.local-stack).
[positional-arguments]
up env_file=".env.local-stack":
    @python3 tools/dev/stack.py up "$1"

# Stop the local stack while retaining its database and audio data.
[positional-arguments]
down env_file=".env.local-stack":
    @python3 tools/dev/stack.py down "$1"

# Show the local stack's container status.
[positional-arguments]
status env_file=".env.local-stack":
    @python3 tools/dev/stack.py status "$1"

# Follow logs, optionally for one Compose service.
[positional-arguments]
logs env_file=".env.local-stack" service="":
    @python3 tools/dev/stack.py logs "$1" "$2"

# Initialize or start the separate v1-seeded local stack.
[positional-arguments]
seed-up sql_file audio_zip:
    @python3 tools/dev/v1_seed.py up "$1" "$2"

# Stop the v1-seeded stack while preserving its volumes.
seed-down:
    @python3 tools/dev/v1_seed.py down

# Show the v1-seeded stack status.
seed-status:
    @python3 tools/dev/v1_seed.py status
