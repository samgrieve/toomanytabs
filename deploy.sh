#!/bin/bash
# Too Many Tabs: build and (re)start the Docker container on this server.
#
#   ./deploy.sh            deploy the latest main from GitHub
#   ./deploy.sh <commit>   deploy an older commit (roll back)
#
# Run it from the clone, e.g. /mnt/cache/appdata/toomanytabs. The image is
# built locally and never pushed anywhere. The repo is public, so no GitHub
# credentials are needed.
#
# Settings can be overridden with environment variables, e.g.
#   HOST_PORT=8790 ./deploy.sh

# Everything runs inside main(), so bash has read the whole script before
# git replaces this file with the new version.
main() {
  set -euo pipefail

  local APP_DIR NAME IMAGE HOST_PORT RUN_AS DATA_DIR BACKUP_DIR KEEP_BACKUPS ENV_FILE REF
  APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  NAME="${CONTAINER_NAME:-toomanytabs}"
  IMAGE="${IMAGE:-toomanytabs:local}"
  HOST_PORT="${HOST_PORT:-8787}"
  RUN_AS="${RUN_AS:-99:100}"              # Unraid's nobody:users
  DATA_DIR="${DATA_DIR:-$APP_DIR/data}"
  BACKUP_DIR="${BACKUP_DIR:-$APP_DIR/backups}"
  KEEP_BACKUPS="${KEEP_BACKUPS:-10}"
  # Server settings such as ADMIN_PASSWORD=... live here. It's git-ignored,
  # so the git reset below never touches it.
  ENV_FILE="${ENV_FILE:-$APP_DIR/.env}"
  REF="${1:-origin/main}"

  cd "$APP_DIR"

  echo "==> Fetching from GitHub..."
  git fetch --prune origin
  local SELF_BEFORE
  SELF_BEFORE="$(cksum < "$APP_DIR/deploy.sh")"
  # Throws away any local edits to tracked files. data/ and backups/ are
  # git-ignored, so they are never touched.
  git reset --hard "$REF"
  local GIT_SHA
  GIT_SHA="$(git rev-parse --short HEAD)"
  echo "    at $GIT_SHA: $(git log -1 --format=%s)"

  # Bash is running the copy of this script it read before the reset. If the
  # reset brought a new version, start again with that one, so changes to
  # deploy.sh work on the first run. TMT_DEPLOY_RESTARTED stops it looping.
  if [ -z "${TMT_DEPLOY_RESTARTED:-}" ] && [ "$(cksum < "$APP_DIR/deploy.sh")" != "$SELF_BEFORE" ]; then
    echo "==> deploy.sh changed, restarting with the new version..."
    TMT_DEPLOY_RESTARTED=1 exec "$APP_DIR/deploy.sh" "$@"
  fi

  # Build first, while the old container keeps serving. If the build fails,
  # set -e stops here and the old container is left running. The build cache
  # is kept, so a code-only change reuses the npm install layer.
  echo "==> Building image..."
  DOCKER_BUILDKIT=1 docker build --network=host \
    --build-arg GIT_SHA="$GIT_SHA" \
    --tag "$IMAGE" .

  mkdir -p "$DATA_DIR" "$BACKUP_DIR"
  chown -R "$RUN_AS" "$DATA_DIR"

  echo "==> Stopping old container..."
  docker stop "$NAME" >/dev/null 2>&1 || true
  docker rm "$NAME" >/dev/null 2>&1 || true

  # Copy the database while nothing has it open. The -wal and -shm files go
  # with it, since recent writes may still be in the WAL.
  if compgen -G "$DATA_DIR/*.db" >/dev/null; then
    local STAMP
    STAMP="$(date +%Y%m%d-%H%M%S)"
    echo "==> Backing up database to backups/$STAMP..."
    mkdir -p "$BACKUP_DIR/$STAMP"
    cp -p "$DATA_DIR"/*.db* "$BACKUP_DIR/$STAMP/"
    # Keep only the newest $KEEP_BACKUPS backups.
    ls -1d "$BACKUP_DIR"/*/ | sort | head -n -"$KEEP_BACKUPS" | xargs -r rm -rf
  fi

  local ENV_ARGS=()
  if [ -f "$ENV_FILE" ]; then
    ENV_ARGS=(--env-file "$ENV_FILE")
    grep -q '^ADMIN_PASSWORD=.' "$ENV_FILE" || echo "    (no ADMIN_PASSWORD in $ENV_FILE, so the admin zone stays off)"
  else
    echo "    (no $ENV_FILE, so the admin zone stays off)"
  fi

  echo "==> Starting new container..."
  docker run -d \
    --name "$NAME" \
    ${ENV_ARGS[@]+"${ENV_ARGS[@]}"} \
    --user "$RUN_AS" \
    -p "$HOST_PORT":8787 \
    -v "$DATA_DIR":/data \
    --restart unless-stopped \
    --log-opt max-size=20m \
    --log-opt max-file=3 \
    "$IMAGE" >/dev/null

  # Each build moves the toomanytabs:local tag and leaves the previous image
  # untagged ("dangling"), plus build cache. Left alone, that fills the Unraid
  # docker vdisk. Dangling images only: never volumes, never a tagged image.
  echo "==> Cleaning up old images and build cache..."
  docker image prune -f >/dev/null
  docker builder prune -f --reserved-space 2GB >/dev/null

  echo "==> Waiting for the server to answer..."
  local ok=""
  for _ in $(seq 1 30); do
    if curl -fsS "http://localhost:$HOST_PORT/api/health" >/dev/null 2>&1; then
      ok=1
      break
    fi
    sleep 1
  done

  docker logs "$NAME" --tail 20
  if [ -z "$ok" ]; then
    echo "!!  The server did not answer on port $HOST_PORT. Check the logs above." >&2
    exit 1
  fi
  echo "==> Done. Too Many Tabs $GIT_SHA is running on port $HOST_PORT."
}

main "$@"
