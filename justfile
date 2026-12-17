# Show available commands.
default:
    @just --list

# Manage local datasets; run without arguments for help.
[positional-arguments]
dataset *args:
    @python3 tools/dev/dataset.py "$@"

# Start the selected dataset (optionally provide an env file).
[positional-arguments]
up env_file=".env.local-stack.example":
    @python3 tools/dev/dataset.py up --env-file "$1"

# Stop this worktree's stack without deleting its dataset.
down:
    @python3 tools/dev/dataset.py down

# Show the selected dataset and local stack status.
status:
    @python3 tools/dev/dataset.py status

# Follow this worktree's stack logs.
logs:
    @python3 tools/dev/dataset.py logs
