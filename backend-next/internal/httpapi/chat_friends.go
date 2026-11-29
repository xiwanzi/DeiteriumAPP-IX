package httpapi

import (
	"net/http"
)

func (s *Server) registerChatFriends(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/chat/friends", func(w http.ResponseWriter, r *http.Request) {
		u, ok := s.socialUserV2(w, r)
		if !ok {
			return
		}
		friends, err := s.Store.ChatFriends(r.Context(), u.ID)
		if err != nil {
			socialFailureV2(w, r, err)
			return
		}
		success(w, r, map[string]any{"friends": friends})
	})
	mux.HandleFunc("DELETE /api/v1/chat/friends/{playerRef}", func(w http.ResponseWriter, r *http.Request) {
		u, ok := s.socialUserV2(w, r)
		if !ok {
			return
		}
		if err := s.Store.RemoveChatFriend(r.Context(), u, r.PathValue("playerRef")); err != nil {
			socialFailureV2(w, r, err)
			return
		}
		success(w, r, map[string]any{"removed": true})
	})
	mux.HandleFunc("GET /api/v1/chat/friend-requests", func(w http.ResponseWriter, r *http.Request) {
		u, ok := s.socialUserV2(w, r)
		if !ok {
			return
		}
		list, err := s.Store.ChatFriendRequests(r.Context(), u.ID)
		if err != nil {
			socialFailureV2(w, r, err)
			return
		}
		success(w, r, list)
	})
	mux.HandleFunc("POST /api/v1/chat/friend-requests", func(w http.ResponseWriter, r *http.Request) {
		u, ok := s.socialUserV2(w, r)
		if !ok {
			return
		}
		var input struct {
			OtherPlayerRef string `json:"otherPlayerRef"`
			Message        string `json:"message"`
		}
		if err := socialBodyV2(w, r, &input, 4096); err != nil {
			socialFailureV2(w, r, err)
			return
		}
		res, err := s.Store.SendChatFriendRequest(r.Context(), u, input.OtherPlayerRef, input.Message)
		if err != nil {
			socialFailureV2(w, r, err)
			return
		}
		success(w, r, res)
	})
	mux.HandleFunc("POST /api/v1/chat/friend-requests/{requestId}/approve", func(w http.ResponseWriter, r *http.Request) {
		u, ok := s.socialUserV2(w, r)
		if !ok {
			return
		}
		res, err := s.Store.RespondChatFriendRequest(r.Context(), u, r.PathValue("requestId"), true)
		if err != nil {
			socialFailureV2(w, r, err)
			return
		}
		if res.ConversationID != "" {
			s.notifyConversation(r.Context(), res.ConversationID)
		}
		success(w, r, res)
	})
	mux.HandleFunc("POST /api/v1/chat/friend-requests/{requestId}/reject", func(w http.ResponseWriter, r *http.Request) {
		u, ok := s.socialUserV2(w, r)
		if !ok {
			return
		}
		res, err := s.Store.RespondChatFriendRequest(r.Context(), u, r.PathValue("requestId"), false)
		if err != nil {
			socialFailureV2(w, r, err)
			return
		}
		success(w, r, res)
	})
	mux.HandleFunc("DELETE /api/v1/chat/friend-requests/{requestId}", func(w http.ResponseWriter, r *http.Request) {
		u, ok := s.socialUserV2(w, r)
		if !ok {
			return
		}
		if err := s.Store.CancelChatFriendRequest(r.Context(), u, r.PathValue("requestId")); err != nil {
			socialFailureV2(w, r, err)
			return
		}
		success(w, r, map[string]any{"cancelled": true})
	})
}
