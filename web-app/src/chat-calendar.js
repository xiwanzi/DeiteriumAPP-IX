function localDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function clock(date) {
  return [date.getHours(), date.getMinutes()].map(n => String(n).padStart(2, "0")).join(":");
}

export function messageTime(value) {
  const date = localDate(value);
  return date ? clock(date) : "";
}

export function messageDate(value, today) {
  const date = localDate(value);
  if (!date) return "";
  if (date.toDateString() === today.toDateString()) return "今天";
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "昨天";
  const year = date.getFullYear() === today.getFullYear() ? "" : `${date.getFullYear()}年`;
  return `${year}${date.getMonth() + 1}月${date.getDate()}日`;
}

export function conversationTime(value, today) {
  const label = messageDate(value, today);
  return label === "今天" ? messageTime(value) : label;
}

export function sameMessageGroup(previous, message) {
  const a = localDate(previous?.sentAt), b = localDate(message.sentAt);
  return !!a && !!b && previous.sender === message.sender && previous.source === message.source &&
    b >= a && b - a <= 300000 && a.toDateString() === b.toDateString();
}

// A conversation summary may be newer than the last loaded page after reconnect.
export function previewMessage(loaded, summaryTime) {
  const summary = localDate(summaryTime);
  const local = localDate(loaded?.sentAt);
  return summary && (!local || local < summary) ? null : loaded;
}
