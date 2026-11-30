package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/bridge"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/config"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

var errBackupAgentOffline = errors.New("backup agent offline")
var errBackupAgentDeclined = errors.New("backup agent declined the operation")

type backupAgentReply struct {
	Accepted bool            `json:"accepted"`
	Data     json.RawMessage `json:"data"`
}

type backupAgentLink struct {
	ctx          context.Context
	send         func(context.Context, string, string, any) error
	capabilities map[string]bool
	mu           sync.Mutex
	waiters      map[string]chan backupAgentReply
}

type backupAgentHub struct{ links sync.Map }

func (h *backupAgentHub) can(id, command string) bool {
	value, ok := h.links.Load(id)
	return ok && value.(*backupAgentLink).capabilities[command]
}

func (h *backupAgentHub) call(ctx context.Context, id, kind string, payload any) (json.RawMessage, error) {
	value, ok := h.links.Load(id)
	if !ok {
		return nil, errBackupAgentOffline
	}
	link := value.(*backupAgentLink)
	request := store.ID("cmd_")
	reply := make(chan backupAgentReply, 1)
	link.mu.Lock()
	link.waiters[request] = reply
	link.mu.Unlock()
	defer func() {
		link.mu.Lock()
		delete(link.waiters, request)
		link.mu.Unlock()
	}()
	if err := link.send(ctx, kind, request, payload); err != nil {
		return nil, err
	}
	select {
	case result := <-reply:
		if !result.Accepted {
			return nil, errBackupAgentDeclined
		}
		return result.Data, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-link.ctx.Done():
		return nil, errBackupAgentOffline
	}
}

func (l *backupAgentLink) accept(request string, result backupAgentReply) {
	l.mu.Lock()
	defer l.mu.Unlock()
	reply := l.waiters[request]
	if reply != nil {
		select {
		case reply <- result:
		default:
		}
	}
}

func backupAssetHost(asset string) string {
	switch asset {
	case "db:linux-mariadb", "s3:linux":
		return "linux"
	case "db:win-mysql80", "sqlite:login-pvp", "world:amiya", "world:odyssey", "config:windows", "s3:windows":
		return "windows"
	default:
		return ""
	}
}

func (s *Server) backupAgentSocket(w http.ResponseWriter, r *http.Request) {
	auth := r.Header.Get("Authorization")
	if !strings.HasPrefix(auth, "Bearer ") || r.URL.RawQuery != "" || r.Header.Get("Cookie") != "" || r.Header.Get("Origin") != "" {
		failError(w, r, store.ErrUnauthorized)
		return
	}
	agent, ok := s.Config.AuthenticateBackupAgent(r.Header.Get("X-Deuterium-Agent-ID"), strings.TrimPrefix(auth, "Bearer "))
	if !ok {
		failError(w, r, store.ErrUnauthorized)
		return
	}
	c, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer c.CloseNow()
	c.SetReadLimit(32768)
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	stop := context.AfterFunc(s.ctx, cancel)
	defer stop()
	read, cancelHello := context.WithTimeout(ctx, 5*time.Second)
	hello, err := readSocket(read, c)
	cancelHello()
	var version struct {
		Protocol     int      `json:"protocolVersion"`
		Capabilities []string `json:"capabilities,omitempty"`
	}
	if err != nil || hello.Type != "agent.hello" || bridge.Decode(hello.Payload, &version) != nil || version.Protocol != 1 {
		_ = c.Close(websocket.StatusPolicyViolation, "backup protocol version required")
		return
	}
	capabilities := map[string]bool{}
	for _, command := range version.Capabilities {
		switch command {
		case "agent.run.trigger", "agent.snapshot.pin", "agent.restore.map", "agent.restore.cluster", "agent.restore.resume":
			capabilities[command] = true
		default:
			_ = c.Close(websocket.StatusPolicyViolation, "unknown backup capability")
			return
		}
	}
	link := &backupAgentLink{ctx: ctx, capabilities: capabilities, waiters: map[string]chan backupAgentReply{},
		send: func(ctx context.Context, kind, id string, payload any) error {
			return sendSocket(ctx, c, kind, id, payload)
		}}
	if _, duplicate := s.backupAgents.links.LoadOrStore(agent.ID, link); duplicate {
		_ = c.Close(websocket.StatusPolicyViolation, "agent already connected")
		return
	}
	defer s.backupAgents.links.CompareAndDelete(agent.ID, link)
	if sendSocket(ctx, c, "agent.welcome", hello.RequestID, map[string]int{"protocolVersion": 1, "heartbeatSeconds": 20}) != nil {
		return
	}
	for {
		read, timedOut := context.WithTimeout(ctx, 75*time.Second)
		e, err := readSocket(read, c)
		timedOut()
		if err != nil {
			return
		}
		err = s.backupAgentMessage(ctx, agent, link, e)
		if e.Type == "agent.command.result" && err == nil {
			continue
		}
		status := "committed"
		if err != nil {
			status = "rejected"
		}
		if sendSocket(ctx, c, e.Type+".result", e.RequestID, map[string]string{"status": status}) != nil {
			return
		}
	}
}

func (s *Server) backupAgentMessage(ctx context.Context, agent config.BackupAgent, link *backupAgentLink, e bridge.Envelope) error {
	switch e.Type {
	case "agent.heartbeat":
		var h store.BackupHeartbeat
		if bridge.Decode(e.Payload, &h) != nil || h.Total < 0 || h.Free < 0 || h.Free > h.Total || h.Used < 0 ||
			h.ColdBytes < 0 || len(h.OS) > 64 || len(h.Drive) > 32 || len(h.Manifest) > 12_000 ||
			(h.ColdAt != nil && h.ColdAt.After(time.Now().Add(5*time.Minute))) {
			return bridge.ErrProtocol
		}
		return s.Store.RecordBackupHeartbeat(ctx, agent.ID, agent.Host, h)
	case "agent.run.report":
		var in store.BackupRun
		if bridge.Decode(e.Payload, &in) != nil || !bridge.ValidMessageID(in.ID) || len(in.ID) > 40 ||
			len(in.Batch) > 40 || backupAssetHost(in.Asset) != agent.Host || in.StartedAt.IsZero() ||
			in.StartedAt.After(time.Now().Add(5*time.Minute)) || in.DurationMS < 0 || in.DurationMS > 1<<31-1 ||
			in.LogicalBytes < 0 || in.DeltaBytes < 0 || in.VSSPeak < 0 || in.FreezeMS < 0 || in.FreezeMS > 1<<31-1 ||
			len(in.DBLogPosition) > 255 || len(in.SHA256) > 64 {
			return bridge.ErrProtocol
		}
		switch in.Status {
		case "SUCCEEDED":
			if strings.HasPrefix(in.Asset, "s3:") {
				if in.KopiaID != nil || in.LogicalBytes <= 0 || len(in.SHA256) != 64 || strings.Trim(in.SHA256, "0123456789abcdef") != "" {
					return bridge.ErrProtocol
				}
			} else if in.KopiaID == nil || len(*in.KopiaID) > 128 || *in.KopiaID == "" {
				return bridge.ErrProtocol
			}
		case "FAILED", "REJECTED_LOW_SPACE", "RUNNING":
		default:
			return bridge.ErrProtocol
		}
		if in.Status != "RUNNING" && (in.FinishedAt == nil || in.FinishedAt.Before(in.StartedAt) || in.FinishedAt.After(time.Now().Add(5*time.Minute))) {
			return bridge.ErrProtocol
		}
		return s.Store.RecordBackupRun(ctx, agent.ID, in)
	case "agent.command.result":
		var reply backupAgentReply
		if e.RequestID == "" || bridge.Decode(e.Payload, &reply) != nil {
			return bridge.ErrProtocol
		}
		link.accept(e.RequestID, reply)
		return nil
	case "agent.restore.progress":
		if agent.Host != "windows" || !(link.capabilities["agent.restore.map"] || link.capabilities["agent.restore.cluster"]) {
			return bridge.ErrProtocol
		}
		return s.recordBackupRestoreProgress(ctx, e.Payload)
	default:
		return bridge.ErrProtocol
	}
}
