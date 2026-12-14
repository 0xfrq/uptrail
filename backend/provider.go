package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

type outcome struct {
	status, category, reason, result string
	safe                             bool
}

func ambiguous() outcome {
	return outcome{"review", "unconfirmed", "Hasil belum terkonfirmasi. Minta operator memeriksa job sebelum mengulang.", "", false}
}
func temporary() outcome {
	return outcome{"failed", "temporary", "HTTP 503 sebelum pemrosesan.", "", true}
}
func answer(text string) outcome { return outcome{status: "succeeded", result: text} }

type provider struct{ name, base, model, key string }

func configured(prefix, name string) provider {
	p := provider{name, strings.TrimRight(os.Getenv(prefix+"_URL"), "/"), os.Getenv(prefix + "_MODEL"), os.Getenv(prefix + "_API_KEY")}
	independent := aiMode == "opencode" && prefix == "BACKUP"
	if aiMode == "openai" || (independent && (p.base != "" || p.model != "" || p.key != "")) {
		u, e := url.Parse(p.base)
		if e != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Scheme != "https" || p.model == "" || p.key == "" {
			panic("invalid provider config: " + prefix)
		}
		host := strings.TrimSuffix(strings.ToLower(u.Hostname()), ".")
		if independent && (host == "opencode.ai" || strings.HasSuffix(host, ".opencode.ai")) {
			panic("BACKUP_URL must use an independent gateway in coding mode")
		}
	}
	return p
}
func (p provider) run(scenario string, step int, messages []message, job string) outcome {
	english := len(messages) > 1 && messages[0].Role == "system" &&
		messages[0].Content == "Answer in English unless the user requests another language."
	if aiMode == "opencode" && scenario != "normal" {
		if scenario == "timeout" {
			return ambiguous()
		}
		if step == 1 || scenario == "fail" {
			o := temporary()
			o.reason = "Uji 503 sebelum pengiriman ke model."
			return o
		}
	}
	if aiMode == "demo" {
		time.Sleep(950 * time.Millisecond)
		if scenario == "fail" || scenario == "fallback" && step == 1 {
			return temporary()
		}
		if scenario == "timeout" {
			return ambiguous()
		}
		prompt := messages[len(messages)-1].Content
		if strings.Contains(prompt, "09.00 WIB") && strings.Contains(strings.ToLower(prompt), "cron") {
			if english {
				return answer("0 2 * * *\n\nThe server uses UTC. Every day, 02:00 UTC is 09:00 in Jakarta (WIB).")
			}
			return answer("0 2 * * *\n\nServer memakai UTC. Pukul 02.00 UTC sama dengan 09.00 WIB setiap hari.")
		}
		if strings.Contains(strings.ToLower(prompt), "cloud") {
			if english {
				return answer("Cloud computing lets you rent computing power, storage and networking as needed. For example, you can run a website in a container without buying a server.")
			}
			return answer("Cloud memungkinkan kita menyewa komputasi, penyimpanan, dan jaringan sesuai kebutuhan. Misalnya, kamu bisa menjalankan situs dari sebuah container tanpa membeli server sendiri.")
		}
		if english {
			return answer(p.name + " processed your message.\n\n“" + prompt + "”")
		}
		return answer("Pesan berhasil diproses oleh " + p.name + ".\n\n“" + prompt + "”")
	}
	payload := M{"model": p.model, "messages": messages, "stream": false}
	timeout := 8 * time.Second
	codingGateway := p.base == codingBase
	if aiMode == "opencode" {
		timeout = 45 * time.Second
		payload["max_tokens"] = 2048
		lang := "Indonesian"
		if english {
			lang = "English"
			messages = messages[1:]
		}
		instructions := "You are Uptrail Code, a coding assistant for a developer's local cloud console. Help with software engineering, code review and infrastructure. Answer concisely in " + lang + " unless asked otherwise. Never claim to have executed code."
		payload["messages"] = append([]message{{"system", instructions}}, messages...)
		if codingGateway && (p.model == "glm-5.3-flash" || p.model == "minimax-m3.1-flash") {
			payload["reasoning_effort"] = "low"
		}
	}
	body, _ := json.Marshal(payload)
	req, e := http.NewRequest("POST", p.base+"/chat/completions", bytes.NewReader(body))
	if e != nil {
		return ambiguous()
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+p.key)
	if codingGateway {
		req.Header.Set("User-Agent", "Uptrail-Code/1.0")
		req.Header.Set("x-opencode-session", job)
	}
	res, e := (&http.Client{Timeout: timeout, CheckRedirect: noRedirect}).Do(req)
	if e != nil {
		var dial *net.OpError
		if errors.As(e, &dial) && dial.Op == "dial" {
			o := temporary()
			o.reason = "Koneksi ke gateway gagal sebelum permintaan dikirim."
			return o
		}
		return ambiguous()
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case 429:
		return outcome{"failed", "rate_limit", "Kuota atau batas permintaan tercapai. Periksa kuota provider sebelum mencoba lagi.", "", false}
	case 401, 403:
		return outcome{"failed", "authentication", "Autentikasi provider ditolak. Hubungi operator.", "", false}
	case 400, 422:
		return outcome{"failed", "invalid_input", "Provider menolak masukan. Periksa teks dan coba kembali.", "", false}
	case 503:
		// An ordinary upstream 503 is not proof that processing never began.
		if res.Header.Get("X-Request-Processed") == "false" {
			return temporary()
		}
		return ambiguous()
	case 200:
		var reply struct {
			Choices []struct {
				Message message `json:"message"`
				Finish  string  `json:"finish_reason"`
			} `json:"choices"`
		}
		data, e := io.ReadAll(io.LimitReader(res.Body, 262145))
		if e == nil && len(data) <= 262144 && json.Unmarshal(data, &reply) == nil && len(reply.Choices) > 0 {
			m := reply.Choices[0].Message
			if reply.Choices[0].Finish == "length" {
				return outcome{"failed", "length", "Jawaban melewati batas. Minta potongan kode yang lebih singkat.", "", false}
			}
			if m.Role == "assistant" && strings.TrimSpace(m.Content) != "" && !strings.ContainsRune(m.Content, 0) {
				return answer(m.Content)
			}
		}
	}
	return ambiguous()
}
