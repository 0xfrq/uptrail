package main

import (
	"crypto/sha512"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
)

const midtransTestOrder = "UT-1234567890abcdef1234"
const midtransTestKey = "midtrans-test-secret"

func TestMidtransCharge(t *testing.T) {
	t.Setenv("MIDTRANS_SERVER_KEY", midtransTestKey)
	qr := "https://api.sandbox.midtrans.com/v2/qris/ref/qr-code"
	old := midtransClient
	t.Cleanup(func() { midtransClient = old })
	midtransClient = &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		key, pw, ok := r.BasicAuth()
		var in struct {
			PaymentType string `json:"payment_type"`
			Details     struct {
				Order  string `json:"order_id"`
				Amount int64  `json:"gross_amount"`
			} `json:"transaction_details"`
		}
		if r.Method != "POST" || r.URL.String() != midtransBase+"/charge" || !ok || key != midtransTestKey || pw != "" ||
			json.NewDecoder(r.Body).Decode(&in) != nil || in.PaymentType != "qris" || in.Details.Order != midtransTestOrder || in.Details.Amount != 50000 {
			t.Fatal("invalid QRIS charge request")
		}
		reply := fmt.Sprintf(`{"status_code":"201","transaction_status":"pending","payment_type":"qris","currency":"IDR","order_id":%q,"transaction_id":"ref","gross_amount":"50000.00","actions":[{"name":"generate-qr-code","method":"GET","url":%q}]}`, midtransTestOrder, qr)
		return &http.Response{StatusCode: 201, Body: io.NopCloser(strings.NewReader(reply))}, nil
	})}
	ref, link, err := midtransCharge(t.Context(), midtransTestOrder, 50000)
	if err != nil || ref != "ref" || link != qr {
		t.Fatalf("unexpected charge result: %s %s %v", ref, link, err)
	}
}

func TestMidtransAmount(t *testing.T) {
	for _, input := range []string{"", "1.01", "1.000", "1.", "1e4", "+1", "-1", "0.00", "9223372036854775808"} {
		if _, err := midtransAmount(input); err == nil {
			t.Errorf("accepted malformed amount %q", input)
		}
	}
	for _, input := range []string{"50000", "50000.0", "50000.00"} {
		if amount, err := midtransAmount(input); err != nil || amount != 50000 {
			t.Errorf("invalid result for %q", input)
		}
	}
}

// This test writes to a disposable PostgreSQL database selected explicitly.
func TestMidtransSettlement(t *testing.T) {
	dsn := env("PAYMENT_TEST_DATABASE_URL", os.Getenv("MIDTRANS_TEST_DATABASE_URL"))
	if dsn == "" {
		t.Skip("set PAYMENT_TEST_DATABASE_URL to a disposable database")
	}
	t.Setenv("MIDTRANS_SERVER_KEY", midtransTestKey)
	oldDB, oldMode, oldClient := db, payMode, midtransClient
	testDB, err := sql.Open("postgres", dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		db, payMode, midtransClient = oldDB, oldMode, oldClient
		testDB.Close()
	})
	db, payMode = testDB, "midtrans"
	if err := migrate(); err != nil {
		t.Fatal(err)
	}
	owner := token(12)
	order := "UT-" + token(10)
	if _, err := db.Exec("INSERT INTO accounts(id,email,password_hash) VALUES($1,$2,'test')", owner, owner+"@example.invalid"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("INSERT INTO payments(id,owner,amount,mode,reference) VALUES($1,$2,50000,'midtrans','ref')", order, owner); err != nil {
		t.Fatal(err)
	}
	var settled atomic.Bool
	var calls atomic.Int32
	midtransClient = &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		calls.Add(1)
		if r.URL.String() != midtransBase+"/"+order+"/status" {
			return nil, fmt.Errorf("unexpected status URL")
		}
		state, code := "pending", "201"
		if settled.Load() {
			state, code = "settlement", "200"
		}
		reply := fmt.Sprintf(`{"status_code":%q,"transaction_status":%q,"payment_type":"qris","currency":"IDR","fraud_status":"accept","order_id":%q,"transaction_id":"ref","gross_amount":"50000.00"}`, code, state, order)
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(reply))}, nil
	})}
	signature := fmt.Sprintf("%x", sha512.Sum512([]byte(order+"20050000.00"+midtransTestKey)))
	notify := func(sig, ref string) error {
		body := fmt.Sprintf(`{"status_code":"200","transaction_status":"settlement","order_id":%q,"transaction_id":%q,"gross_amount":"50000.00","signature_key":%q}`, order, ref, sig)
		req := httptest.NewRequest("POST", "/webhooks/midtrans", strings.NewReader(body))
		return midtransWebhook(httptest.NewRecorder(), req, "")
	}
	balance := func() int64 {
		var amount int64
		if err := db.QueryRow("SELECT balance FROM accounts WHERE id=$1", owner).Scan(&amount); err != nil {
			t.Fatal(err)
		}
		return amount
	}
	if err := notify("invalid", "ref"); err != denied || calls.Load() != 0 {
		t.Fatal("invalid signature reached the status API")
	}
	if err := notify(signature, "wrong-ref"); err != invalid {
		t.Fatal("wrong transaction reference accepted")
	}
	if err := notify(signature, "ref"); err != nil || balance() != 0 {
		t.Fatal("notification credited a transaction that Midtrans still marked pending")
	}
	check := httptest.NewRequest("POST", "/api/payments/"+order+"/check", nil)
	check.SetPathValue("id", order)
	callsBefore := calls.Load()
	if err := checkMidtrans(httptest.NewRecorder(), check, "another-owner"); err != sql.ErrNoRows || calls.Load() != callsBefore {
		t.Fatal("status check exposed another owner's order")
	}
	settled.Store(true)
	var wg sync.WaitGroup
	for range 3 {
		wg.Go(func() {
			if err := notify(signature, "ref"); err != nil {
				t.Errorf("settlement error: %v", err)
			}
		})
	}
	wg.Wait()
	if err := checkMidtrans(httptest.NewRecorder(), check, owner); err != nil || balance() != 50000 {
		t.Fatal("settlement did not produce exactly one credit")
	}
	var entries int
	if err := db.QueryRow("SELECT count(*) FROM ledger WHERE payment_id=$1", order).Scan(&entries); err != nil || entries != 1 {
		t.Fatalf("expected one ledger entry, got %d (%v)", entries, err)
	}
}
