#!/bin/sh
# Lightweight path for the dedicated WSL distro. Reuse the installed compilers.
set -eu
export GOMAXPROCS=2 CGO_ENABLED=0 GOMEMLIMIT=240MiB
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
mkdir -p "$dir/server/etc/ssl/certs" "$dir/site"
cp /etc/ssl/certs/ca-certificates.crt "$dir/server/etc/ssl/certs/"
cp -r web/dist "$dir/server/web"
(cd backend && go build -trimpath -ldflags="-s -w" -o "$dir/server/app" . && go build -trimpath -ldflags="-s -w" -o "$dir/site/hello" ./site)
if [ "${1:-}" = "--package" ]; then
    mkdir -p dist/uptrail-origin
    tar -C "$dir/server" -czf dist/uptrail-origin/server.tar.gz .
    tar -C "$dir/site" -czf dist/uptrail-origin/site.tar.gz .
    cp compose.yaml dist/uptrail-origin/
    (cd dist/uptrail-origin && sha256sum compose.yaml server.tar.gz site.tar.gz > SHA256SUMS)
    exit 0
fi
install_image() {
    digest=$(cd "$dir/$1" && find . -type f | sort | xargs sha256sum | sha256sum | cut -d' ' -f1)
    previous=$(docker image inspect -f '{{index .Config.Labels "uptrail.digest"}}' "$2" 2>/dev/null || true)
    if [ "$digest" != "$previous" ]; then
        tar -C "$dir/$1" -cf - . | docker import -c "LABEL uptrail.digest=$digest" \
            -c 'USER 65532:65532' -c "$3" - "$2"
    fi
}
install_image site uptrail-site:1 'ENTRYPOINT ["/hello"]'
install_image server uptrail-local:1 'ENTRYPOINT ["/app"]'
docker compose up -d --no-build
