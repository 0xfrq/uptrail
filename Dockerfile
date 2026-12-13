FROM node:24-alpine AS ui
WORKDIR /web
COPY web/package*.json ./
RUN npm ci --no-audit --no-fund
COPY web .
RUN npm run build

FROM golang:1.26-alpine AS compile
ENV CGO_ENABLED=0 GOMAXPROCS=2 GOMEMLIMIT=300MiB
WORKDIR /src
COPY backend/go.* ./
RUN go mod download
COPY backend .
RUN go build -trimpath -ldflags="-s -w" -o /app . && go build -trimpath -ldflags="-s -w" -o /hello ./site

FROM scratch AS site
COPY --from=compile /hello /hello
USER 65532:65532
ENTRYPOINT ["/hello"]

FROM scratch AS server
COPY --from=compile /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=compile /app /app
COPY --from=ui /web/dist /web
USER 65532:65532
ENTRYPOINT ["/app"]
