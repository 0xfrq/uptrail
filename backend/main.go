package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/mail"
	"net/url"
	"os"
	"strings"
	"time"

	_ "github.com/lib/pq"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
)

//go:embed schema.sql
var schema string
var db *sql.DB
var sessions = redis.NewClient(&redis.Options{Addr: "redis:6379", PoolSize: 4})
var aiMode, payMode, origin = env("AI_MODE", "demo"), env("PAYMENT_MODE", "demo"), env("PUBLIC_URL", "http://localhost:8787")

type M = map[string]any
type handler func(http.ResponseWriter, *http.Request, string) error
type problem struct {
	status        int
	code, message string
}

func (e problem) Error() string { return e.message }

var invalid = problem{400, "invalid_input", "Periksa data yang dikirim."}
var denied = problem{401, "authentication", "Sesi atau API key tidak sah. Silakan masuk atau periksa key."}
var missing = problem{404, "not_found", "Data tidak ditemukan."}
var conflict = problem{409, "conflict", "Status telah berubah. Periksa kembali riwayat."}

func env(k, d string) string {
	if s := os.Getenv(k); s != "" {
		return s
	}
	return d
}
func token(n int) string {
	b := make([]byte, n)
	if _, e := rand.Read(b); e != nil {
		panic(e)
	}
	return hex.EncodeToString(b)
}
func hash(s string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(s))) }
func read(r *http.Request, v any) error {
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if d.Decode(v) != nil || d.Decode(new(any)) != io.EOF {
		return invalid
	}
	return nil
}
func send(w http.ResponseWriter, status int, v any) error {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	return json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, err error) {
	var p problem
	if errors.Is(err, sql.ErrNoRows) {
		p = missing
	} else if !errors.As(err, &p) {
		log.Printf("request error: %T", err)
		p = problem{503, "unavailable", "Layanan belum tersedia. Coba lagi sebentar lagi."}
	}
	send(w, p.status, M{"error": M{"code": p.code, "message": p.message}})
}

// Auto mode is for a loopback-bound origin behind a trusted proxy that sets
// X-Forwarded-Proto and preserves the public Host header.
func requestOrigin(r *http.Request) string {
	if origin != "auto" {
		return origin
	}
	scheme := "http"
	if r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https" {
		scheme = "https"
	}
	return (&url.URL{Scheme: scheme, Host: r.Host}).String()
}

func route(path, auth string, fn handler) {
	http.HandleFunc(path, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		r.Body = http.MaxBytesReader(w, r.Body, 65536)
		var uid string
		var err error
		usesKey := auth == "key" || (auth == "either" && r.Header.Get("Authorization") != "")
		if r.Method != "GET" && auth != "webhook" && !usesKey {
			if o := r.Header.Get("Origin"); o != "" && o != requestOrigin(r) {
				fail(w, problem{403, "origin", "Alamat aplikasi tidak sesuai PUBLIC_URL."})
				return
			}
			if r.Header.Get("X-Uptrail") != "1" {
				fail(w, invalid)
				return
			}
		}
		if usesKey {
			key, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
			if !ok || db.QueryRow("SELECT owner FROM api_keys WHERE digest=$1 AND revoked_at IS NULL", hash(key)).Scan(&uid) != nil {
				err = denied
			}
		} else if auth == "session" || auth == "either" || auth == "optional" {
			c, e := r.Cookie("uptrail")
			if e != nil {
				err = denied
			} else {
				uid, err = sessions.Get(r.Context(), hash(c.Value)).Result()
				if errors.Is(err, redis.Nil) {
					err = denied
				}
			}
		}
		if auth == "optional" && errors.Is(err, denied) {
			uid, err = "", nil
		}
		if err == nil {
			err = fn(w, r, uid)
		}
		if err != nil {
			fail(w, err)
		}
	})
}
func cookie(w http.ResponseWriter, r *http.Request, s string, age int) {
	http.SetCookie(w, &http.Cookie{Name: "uptrail", Value: s, MaxAge: age, HttpOnly: true, Secure: strings.HasPrefix(requestOrigin(r), "https://"), SameSite: http.SameSiteLaxMode, Path: "/"})
}
func account(w http.ResponseWriter, r *http.Request, _ string) error {
	var in struct{ Email, Password string }
	if read(r, &in) != nil {
		return invalid
	}
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))
	if a, e := mail.ParseAddress(in.Email); e != nil || a.Address != in.Email || len(in.Email) > 254 || len(in.Password) < 8 || len(in.Password) > 72 {
		return problem{400, "invalid_input", "Gunakan email valid dan kata sandi 8–72 byte."}
	}
	var uid, pw string
	if r.URL.Path == "/api/register" {
		h, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
		if err != nil {
			return err
		}
		err = db.QueryRow("INSERT INTO accounts(id,email,password_hash) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id", token(16), in.Email, string(h)).Scan(&uid)
		if errors.Is(err, sql.ErrNoRows) {
			return problem{409, "exists", "Email sudah terdaftar. Silakan masuk."}
		}
		if err != nil {
			return err
		}
	} else if db.QueryRow("SELECT id,password_hash FROM accounts WHERE email=$1", in.Email).Scan(&uid, &pw) != nil || bcrypt.CompareHashAndPassword([]byte(pw), []byte(in.Password)) != nil {
		return problem{401, "authentication", "Email atau kata sandi salah."}
	}
	s := token(32)
	if err := sessions.Set(r.Context(), hash(s), uid, 24*time.Hour).Err(); err != nil {
		return err
	}
	cookie(w, r, s, 86400)
	return send(w, 200, M{"email": in.Email})
}
func logout(w http.ResponseWriter, r *http.Request, _ string) error {
	c, _ := r.Cookie("uptrail")
	if err := sessions.Del(r.Context(), hash(c.Value)).Err(); err != nil {
		return err
	}
	cookie(w, r, "", -1)
	return send(w, 200, M{"ok": true})
}
func keys(w http.ResponseWriter, r *http.Request, uid string) error {
	if r.Method == "DELETE" {
		var id string
		if err := db.QueryRow("UPDATE api_keys SET revoked_at=now() WHERE owner=$1 AND id=$2 AND revoked_at IS NULL RETURNING id", uid, r.PathValue("id")).Scan(&id); err != nil {
			return err
		}
		return send(w, 200, M{"id": id})
	}
	id, k := token(12), "ut_"+token(32)
	if _, err := db.Exec("INSERT INTO api_keys(id,owner,digest,prefix) VALUES($1,$2,$3,$4)", id, uid, hash(k), k[:11]); err != nil {
		return err
	}
	return send(w, 201, M{"id": id, "key": k})
}
func snapshot(r *http.Request, uid string) (json.RawMessage, error) {
	var data []byte
	err := db.QueryRowContext(r.Context(), `SELECT json_build_object('email',email,'balance',balance,'available',balance-reserved,'reserved',reserved,
 'operator',operator,
 'ai_access',CASE WHEN $2::boolean THEN json_build_object('granted',ai_demo_grant=$3,
 'remaining',greatest(0,least($4::integer-coalesce((SELECT used FROM ai_daily_usage WHERE day=`+todayUTC+` AND scope='account:'||$1),0),
 $5::integer-coalesce((SELECT used FROM ai_daily_usage WHERE day=`+todayUTC+` AND scope='global'),0)))) END,
 'payments',ARRAY(SELECT to_jsonb(p)-'owner' FROM payments p WHERE owner=$1 ORDER BY created_at DESC LIMIT 30),
 'entries',ARRAY(SELECT (to_jsonb(l)-'owner') || jsonb_build_object('provider', j.provider) FROM ledger l LEFT JOIN jobs j ON l.job_id=j.id WHERE l.owner=$1 ORDER BY l.id DESC LIMIT 100),
 'keys',ARRAY(SELECT to_jsonb(k)-'owner'-'digest' FROM api_keys k WHERE owner=$1 ORDER BY created_at DESC LIMIT 30),
 'deployments',ARRAY(SELECT to_jsonb(d)-'owner' FROM deployments d WHERE owner=$1 ORDER BY created_at DESC LIMIT 30),
 'recovery',(`+recoveryJSON+`),
 'jobs',ARRAY(SELECT `+jobJSON+` FROM jobs j WHERE j.owner=$1 ORDER BY created_at DESC LIMIT 25))
 FROM accounts WHERE id=$1`, uid, demoCode != "", hash(demoCode), demoPerAccount, demoTotal).Scan(&data)
	return data, err
}
func state(w http.ResponseWriter, r *http.Request, uid string) error {
	data, err := snapshot(r, uid)
	if err != nil {
		return err
	}
	return sendSnapshot(w, r, data)
}
func codingKey() string {
	return env("CODING_API_KEY", os.Getenv("OPENCODE_TOKEN"))
}
func config() M {
	return M{"payment": payMode, "sandbox_auto_approve": sandboxAutoApproval(), "ai": publicMode(aiMode), "model": alias, "models": catalog(), "price": price}
}
func endpoints() {
	events := &updates{clients: make(map[chan struct{}]string)}
	go events.run()
	route("GET /api/events", "session", events.stream)
	route("GET /api/config", "", func(w http.ResponseWriter, r *http.Request, _ string) error {
		return send(w, 200, config())
	})
	route("GET /api/bootstrap", "optional", func(w http.ResponseWriter, r *http.Request, uid string) error {
		var data json.RawMessage
		if uid != "" {
			var err error
			data, err = snapshot(r, uid)
			if err != nil {
				return err
			}
		}
		body, err := json.Marshal(M{"config": config(), "state": data})
		if err != nil {
			return err
		}
		return sendSnapshot(w, r, body)
	})
	route("POST /api/register", "", account)
	route("POST /api/login", "", account)
	route("POST /api/logout", "session", logout)
	route("GET /api/state", "session", state)
	route("POST /api/ai-access", "session", redeemDemo)
	route("GET /api/operator/reviews", "session", listReviews)
	route("POST /api/operator/reviews/{id}", "session", reviewJob)
	route("POST /api/keys", "session", keys)
	route("DELETE /api/keys/{id}", "session", keys)
	route("POST /api/payments", "session", pay)
	route("GET /api/payments/{id}", "session", getPayment)
	route("POST /api/payments/{id}/simulate", "session", simulate)
	route("POST /webhooks/sumopod", "webhook", webhook)
	route("POST /webhooks/midtrans", "webhook", midtransWebhook)
	route("POST /api/payments/{id}/check", "session", checkMidtrans)
	route("POST /api/deployments", "session", deploy)
	route("POST /api/deployments/{id}/{action}", "session", deploy)
	route("GET /sites/{id}/", "", site)
	route("GET /v1/models", "key", models)
	route("POST /v1/chat/completions", "key", submit)
	route("POST /api/jobs", "either", submit)
	route("GET /api/jobs/{id}", "either", getJob)
	route("POST /api/jobs/{id}/retry", "session", retry)
	route("POST /api/jobs/{id}/redeliver", "either", redeliver)
	route("GET /api/jobs/{id}/receipt", "either", receipt)
	http.Handle("GET /", staticFiles("/web"))
}
func migrate() error {
	tx, e := db.Begin()
	if e != nil {
		return e
	}
	defer tx.Rollback()
	if _, e = tx.Exec("SELECT pg_advisory_xact_lock(91717)"); e != nil {
		return e
	}
	if _, e = tx.Exec(schema); e != nil {
		return e
	}
	return tx.Commit()
}
func main() {
	if len(os.Args) < 2 {
		log.Fatal("role missing")
	}
	role := os.Args[1]
	var err error
	db, err = sql.Open("postgres", os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal("invalid database config")
	}
	db.SetMaxOpenConns(7)
	if err = migrate(); err != nil {
		log.Fatal(err)
	}
	if aiMode == "coding" {
		aiMode = "opencode"
	}
	if aiMode != "demo" && aiMode != "openai" && aiMode != "opencode" {
		log.Fatal("AI_MODE invalid")
	}
	configureDemoQuota()
	switch role {
	case "migrate":
		return
	case "api":
		if origin != "auto" {
			u, e := url.Parse(origin)
			if e != nil || u.Host == "" || u.Path != "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Scheme != "http" && u.Scheme != "https") {
				log.Fatal("PUBLIC_URL invalid")
			}
		}
		switch payMode {
		case "demo":
		case "sandbox":
			if os.Getenv("SUMOPOD_API_KEY") == "" || os.Getenv("SUMOPOD_WEBHOOK_TOKEN") == "" {
				log.Fatal("SumoPod sandbox payment config incomplete")
			}
		case "midtrans":
			if os.Getenv("MIDTRANS_SERVER_KEY") == "" {
				log.Fatal("Midtrans sandbox MIDTRANS_SERVER_KEY missing")
			}
		default:
			log.Fatal("PAYMENT_MODE invalid")
		}
		log.Printf("Uptrail • payment=%s ai=%s", payMode, publicMode(aiMode))
		endpoints()
		srv := http.Server{Addr: ":8787", ReadTimeout: 10 * time.Second, WriteTimeout: 35 * time.Second, IdleTimeout: 45 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Referrer-Policy", "no-referrer")
			w.Header().Set("X-Frame-Options", "DENY")
			http.DefaultServeMux.ServeHTTP(w, r)
		})}
		log.Fatal(srv.ListenAndServe())
	case "worker":
		worker()
	case "inbox":
		inboxServer()
	case "executor":
		executor()
	case "confirm-failed":
		if len(os.Args) != 3 {
			log.Fatal("confirm-failed <job_id>")
		}
		if e := confirmFailure(os.Args[2], "cli", "Operator confirmed the request failed."); e != nil {
			log.Fatal(e)
		}
	case "retry":
		if len(os.Args) != 3 {
			log.Fatal("retry <job_id>")
		}
		id, e := rerun("", os.Args[2], "cli", "Operator authorized a replacement job.")
		if e != nil {
			log.Fatal(e)
		}
		fmt.Println(id)
	case "grant-operator", "revoke-operator":
		if len(os.Args) != 3 {
			log.Fatal(role + " <account-email>")
		}
		var email string
		if e := db.QueryRow("UPDATE accounts SET operator=$2 WHERE email=$1 RETURNING email",
			strings.ToLower(strings.TrimSpace(os.Args[2])), role == "grant-operator").Scan(&email); e != nil {
			log.Fatal(e)
		}
		fmt.Println(email)
	default:
		log.Fatal("unknown role")
	}
}

var ctx = context.Background()
