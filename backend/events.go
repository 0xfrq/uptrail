package main

import (
	"github.com/lib/pq"
	"log"
	"net/http"
	"os"
	"sync"
	"time"
)

// Notifications only wake readers. PostgreSQL rows remain the source of truth.
func listen(channel string) *pq.Listener {
	l := pq.NewListener(os.Getenv("DATABASE_URL"), time.Second, 15*time.Second, nil)
	if err := l.Listen(channel); err != nil {
		log.Fatal(err)
	}
	return l
}
func waitForWork(l *pq.Listener) {
	select {
	case <-l.Notify:
	case <-time.After(5 * time.Second):
	}
}

type updates struct {
	mu      sync.Mutex
	clients map[chan struct{}]string
}

func (u *updates) broadcast(owner string) {
	u.mu.Lock()
	defer u.mu.Unlock()
	for ch, id := range u.clients {
		if id == owner || owner == "" {
			select {
			case ch <- struct{}{}:
			default:
			}
		}
	}
}
func (u *updates) run() {
	l := listen("ut_changed")
	defer l.Close()
	for msg := range l.Notify {
		if msg == nil {
			u.broadcast("")
		} else {
			u.broadcast(msg.Extra)
		}
	}
}

func (u *updates) stream(w http.ResponseWriter, r *http.Request, uid string) error {
	f, ok := w.(http.Flusher)
	if !ok {
		return problem{503, "unsupported", "Pembaruan otomatis tidak tersedia."}
	}
	token, _ := r.Cookie("uptrail")
	ch := make(chan struct{}, 1)
	u.mu.Lock()
	u.clients[ch] = uid
	u.mu.Unlock()
	defer func() { u.mu.Lock(); delete(u.clients, ch); u.mu.Unlock() }()
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("X-Accel-Buffering", "no")
	heartbeat := time.NewTicker(24 * time.Second)
	defer heartbeat.Stop()
	control := http.NewResponseController(w)
	packet := "event: ready\ndata: 1\n\n"
	for {
		if control.SetWriteDeadline(time.Now().Add(32*time.Second)) != nil {
			return nil
		}
		if _, e := w.Write([]byte(packet)); e != nil {
			return nil
		}
		f.Flush()
		select {
		case <-r.Context().Done():
			return nil
		case <-ch:
			packet = "data: 1\n\n"
		case <-heartbeat.C:
			if sessions.Get(r.Context(), hash(token.Value)).Val() != uid {
				return nil
			}
			packet = ": keepalive\n\n"
		}
	}
}
