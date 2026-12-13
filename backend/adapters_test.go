package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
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
