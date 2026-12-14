package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

func TestProviderPolicy(t *testing.T) {
	old := aiMode
	aiMode = "openai"
	defer func() { aiMode = old }()
	for _, tc := range []struct {
		code         int
		before       bool
		body, status string
		safe         bool
	}{
		{503, false, "", "review", false},
		{503, true, "", "failed", true},
		{401, false, "secret", "failed", false},
		{400, false, "secret", "failed", false},
		{200, false, "{}", "review", false},
		{200, false, `{"choices":[{"message":{"role":"assistant","content":"halo"}}]}`, "succeeded", false},
	} {
		t.Run(fmt.Sprintf("%d-%s", tc.code, tc.status), func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var data input
				if r.URL.Path != "/v1/chat/completions" || r.Header.Get("Authorization") != "Bearer provider-secret" || json.NewDecoder(r.Body).Decode(&data) != nil || data.Model != "chat-small" || data.Scenario != "" {
					t.Error("invalid provider request")
				}
				if tc.before {
					w.Header().Set("X-Request-Processed", "false")
				}
				w.WriteHeader(tc.code)
				io.WriteString(w, tc.body)
			}))
			defer server.Close()
			p := provider{"Aruna", server.URL + "/v1", "chat-small", "provider-secret"}
			o := p.run("normal", 1, []message{{"user", "test"}}, "job-test")
			if o.status != tc.status || o.safe != tc.safe || strings.Contains(o.reason, "secret") || (tc.status == "succeeded" && o.result != "halo") {
				t.Fatalf("unexpected outcome %+v", o)
			}
		})
	}
}

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestCodingAliasIndependentBackup(t *testing.T) {
	old, transport := aiMode, http.DefaultTransport
	aiMode = "opencode"
	t.Setenv("CODING_API_KEY", "coding-fixture")
	t.Setenv("BACKUP_URL", "https://backup.example.invalid/v1")
	t.Setenv("BACKUP_MODEL", "backup-chat")
	t.Setenv("BACKUP_API_KEY", "backup-fixture")
	defer func() { aiMode = old; http.DefaultTransport = transport }()
	backup := configured("BACKUP", "External backup")
	routes := goProviders(alias, backup)
	if got := goProviders("glm-5.3-flash", backup); got[1].base != codingBase {
		t.Fatal("explicit model unexpectedly switched to the alias backup")
	}
	http.DefaultTransport = roundTrip(func(r *http.Request) (*http.Response, error) {
		expectedAuth := "Bearer coding-fixture"
		expectedModel := "glm-5.3-flash"
		if r.URL.Hostname() == "backup.example.invalid" {
			expectedAuth = "Bearer backup-fixture"
			expectedModel = "backup-chat"
			if r.Header.Get("x-opencode-session") != "" {
				t.Fatal("primary session header leaked to backup")
			}
		} else if r.URL.Hostname() != "opencode.ai" || r.Header.Get("x-opencode-session") != "job_test" {
			t.Fatal("primary route lost its session metadata")
		}
		var payload input
		if r.Header.Get("Authorization") != expectedAuth || json.NewDecoder(r.Body).Decode(&payload) != nil || payload.Model != expectedModel {
			t.Fatal("incorrect route credential or model")
		}
		if expectedModel == "glm-5.3-flash" {
			return &http.Response{StatusCode: 503, Header: http.Header{"X-Request-Processed": []string{"false"}}, Body: io.NopCloser(strings.NewReader(""))}, nil
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"choices":[{"message":{"role":"assistant","content":"backup result"}}]}`))}, nil
	})
	messages := []message{{"user", "Write one line of Go."}}
	if primary := routes[0].run("normal", 1, messages, "job_test"); !primary.safe {
		t.Fatal("verified pre-processing failure did not allow fallback")
	}
	if fallback := routes[1].run("normal", 2, messages, "job_test"); fallback.status != "succeeded" || fallback.result != "backup result" {
		t.Fatalf("unexpected backup outcome: %+v", fallback)
	}
	http.DefaultTransport = roundTrip(func(r *http.Request) (*http.Response, error) {
		return nil, &net.OpError{Op: "dial", Net: "tcp", Err: fmt.Errorf("fixture network failure")}
	})
	if primary := routes[0].run("normal", 1, messages, "job_test"); !primary.safe {
		t.Fatal("gateway connection failure occurred before sending the request")
	}
}
func TestSandboxContract(t *testing.T) {
	old, transport := payMode, http.DefaultTransport
	payMode = "sandbox"
	t.Setenv("SUMOPOD_API_KEY", "local-fixture")
	defer func() { payMode = old; http.DefaultTransport = transport }()
	http.DefaultTransport = roundTrip(func(r *http.Request) (*http.Response, error) {
		var data M
		if r.Method != "POST" || r.URL.String() != "https://api-pay-sandbox.sumopod.com/api/v1/payments" || r.Header.Get("X-Api-Key") != "local-fixture" ||
			json.NewDecoder(r.Body).Decode(&data) != nil || data["order_id"] != "UT-test" || data["amount"] != float64(50000) || data["payment_method_type_code"] != "QRIS" || data["currency"] != "IDR" {
			t.Fatal("invalid payment request")
		}
		body := `{"data":{"payment_id":"fixture","payment_link_url":"https://example.org/fixture"}}`
		return &http.Response{StatusCode: 201, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	id, link, err := paymentLink(t.Context(), "UT-test", 50000)
	if err != nil || id != "fixture" || link != "https://example.org/fixture" {
		t.Fatal("invalid sandbox response")
	}
}

func TestSandboxWebhookProbeDoesNotSettle(t *testing.T) {
	old := payMode
	payMode = "sandbox"
	t.Cleanup(func() { payMode = old })
	t.Setenv("SUMOPOD_WEBHOOK_TOKEN", "fixture-webhook-reference")
	cases := []struct {
		body   string
		secret string
		err    error
	}{
		{`{"event_type":"webhook.test","data":{"message":"test delivery"}}`, "fixture-webhook-reference", nil},
		{`{"event":"test"}`, "fixture-webhook-reference", nil},
		{`{"type":"ping"}`, "fixture-webhook-reference", nil},
		{`{"event_type":"webhook.test"}`, "", denied},
		{`{"event_type":"payment.completed","data":{}}`, "fixture-webhook-reference", invalid},
		{`{"event_type":"payment.completed","event":"webhook.test"}`, "fixture-webhook-reference", invalid},
		{`{}`, "fixture-webhook-reference", invalid},
	}
	for _, tc := range cases {
		req := httptest.NewRequest("POST", "/webhooks/sumopod", strings.NewReader(tc.body))
		req.Header.Set("X-Webhook-Token", tc.secret)
		rec := httptest.NewRecorder()
		if err := webhook(rec, req, ""); err != tc.err {
			t.Fatalf("webhook(%s) = %v, want %v", tc.body, err, tc.err)
		}
		if tc.err == nil && (rec.Code != 200 || !strings.Contains(rec.Body.String(), `"test":true`)) {
			t.Fatalf("unexpected response to test webhook: %d %s", rec.Code, rec.Body.String())
		}
	}
}

func TestSandboxAutoApproval(t *testing.T) {
	dsn := env("PAYMENT_TEST_DATABASE_URL", "")
	if dsn == "" {
		t.Skip("set PAYMENT_TEST_DATABASE_URL to a disposable database")
	}
	testDB, err := sql.Open("postgres", dsn)
	if err != nil {
		t.Fatal(err)
	}
	oldDB, oldMode, oldAuto, transport := db, payMode, autoApproveSandbox, http.DefaultTransport
	db, payMode, autoApproveSandbox = testDB, "sandbox", true
	t.Cleanup(func() {
		db, payMode, autoApproveSandbox, http.DefaultTransport = oldDB, oldMode, oldAuto, transport
		testDB.Close()
	})
	if err := migrate(); err != nil {
		t.Fatal(err)
	}
	owner := token(12)
	if _, err := db.Exec("INSERT INTO accounts(id,email,password_hash) VALUES ($1,$2,'fixture')", owner, owner+"@example.invalid"); err != nil {
		t.Fatal(err)
	}
	checkout := "https://sandbox.example.invalid/checkout"
	ref := token(12)
	upstreamOK := true
	http.DefaultTransport = roundTrip(func(r *http.Request) (*http.Response, error) {
		var request paymentData
		if r.Method != "POST" || json.NewDecoder(r.Body).Decode(&request) != nil ||
			request.Amount != 1000 || request.Order == "" {
			t.Fatal("invalid sandbox checkout request")
		}
		if !upstreamOK {
			return &http.Response{StatusCode: 503, Body: io.NopCloser(strings.NewReader("{}"))}, nil
		}
		payload := fmt.Sprintf(`{"data":{"order_id":%q,"payment_id":%q,"amount":1000,"payment_link_url":%q}}`,
			request.Order, ref, checkout)
		return &http.Response{StatusCode: 201, Body: io.NopCloser(strings.NewReader(payload))}, nil
	})
	topUp := func() (order struct {
		paymentData
		URL  string `json:"url"`
		Auto bool   `json:"sandbox_auto_approved"`
	}) {
		req := httptest.NewRequest("POST", "/api/payments", strings.NewReader(`{"amount":1000}`))
		rec := httptest.NewRecorder()
		if err := pay(rec, req, owner); err != nil || rec.Code != 200 {
			t.Fatalf("top-up response %d: %v", rec.Code, err)
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &order); err != nil {
			t.Fatal(err)
		}
		return order
	}
	order := topUp()
	if !order.Auto || order.Status != "completed" || order.URL != checkout || order.ID == "" {
		t.Fatal("checkout was not saved with local approval")
	}
	completion := paymentData{Order: order.ID, Ref: ref, Amount: 1000, Status: "completed"}
	for range 2 {
		if err := settle(completion); err != nil {
			t.Fatal(err)
		}
	}
	upstreamOK = false
	failed := topUp()
	if failed.Auto || failed.Status != "pending" || failed.URL != "" {
		t.Fatal("checkout failure changed the balance")
	}
	var balance, count int
	if err := db.QueryRow(`SELECT balance,(SELECT count(*) FROM ledger WHERE owner=$1) FROM accounts WHERE id=$1`, owner).
		Scan(&balance, &count); err != nil || balance != 1000 || count != 1 {
		t.Fatalf("expected one test credit, got %d balance and %d entries: %v", balance, count, err)
	}
}

func TestSandboxWebhookCreditsOnce(t *testing.T) {
	dsn := env("PAYMENT_TEST_DATABASE_URL", "")
	if dsn == "" {
		t.Skip("set PAYMENT_TEST_DATABASE_URL to a disposable database")
	}
	testDB, err := sql.Open("postgres", dsn)
	if err != nil {
		t.Fatal(err)
	}
	oldDB, oldMode := db, payMode
	db, payMode = testDB, "sandbox"
	t.Cleanup(func() { db, payMode = oldDB, oldMode; testDB.Close() })
	t.Setenv("SUMOPOD_WEBHOOK_TOKEN", "fixture-webhook-reference")
	if err := migrate(); err != nil {
		t.Fatal(err)
	}
	owner, order, ref := token(12), "UT-"+token(12), token(12)
	if _, err := db.Exec("INSERT INTO accounts(id,email,password_hash) VALUES ($1,$2,'fixture')", owner, owner+"@example.invalid"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("INSERT INTO payments(id,owner,mode,reference,amount) VALUES ($1,$2,'sandbox',$3,50000)", order, owner, ref); err != nil {
		t.Fatal(err)
	}
	notify := func(secret, state, reference string, amount int) error {
		status := state
		if state == "completed" {
			status = "paid"
		}
		body := fmt.Sprintf(`{"event_type":"payment.%s","data":{"status":%q,"payment_id":%q,"order_id":%q,"currency":"IDR","amount":%d}}`,
			state, status, reference, order, amount)
		request := httptest.NewRequest("POST", "/webhooks/sumopod", strings.NewReader(body))
		request.Header.Set("X-Webhook-Token", secret)
		return webhook(httptest.NewRecorder(), request, "")
	}
	secret := "fixture-webhook-reference"
	if notify("bad", "completed", ref, 50000) != denied ||
		notify(secret, "completed", "wrong", 50000) != invalid || notify(secret, "completed", ref, 49999) != invalid {
		t.Fatal("expected wrong token, reference and amount to be rejected")
	}
	var pending string
	if err := db.QueryRow("SELECT status FROM payments WHERE id=$1", order).Scan(&pending); err != nil || pending != "pending" {
		t.Fatalf("expected pending, got %q: %v", pending, err)
	}
	var parallel sync.WaitGroup
	for range 3 {
		parallel.Go(func() {
			if err := notify(secret, "completed", ref, 50000); err != nil {
				t.Errorf("completion webhook rejected: %v", err)
			}
		})
	}
	parallel.Wait()
	if err := notify(secret, "expired", ref, 50000); err != nil {
		t.Fatal(err)
	}
	var terminal string
	var balance int64
	var entries int
	err = db.QueryRow(`SELECT p.status,a.balance,(SELECT count(*) FROM ledger WHERE payment_id=p.id)
 FROM accounts a JOIN payments p ON a.id=p.owner WHERE p.id=$1`, order).Scan(&terminal, &balance, &entries)
	if err != nil || terminal != "completed" || balance != 50000 || entries != 1 {
		t.Fatalf("expected completion and one credit, got %q / %d / %d: %v", terminal, balance, entries, err)
	}
}
