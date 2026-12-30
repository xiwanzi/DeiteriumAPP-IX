export function newsFromText(text, headline, tab) {
  const content = text.replace(/\r\n?/g, "\n").trim();
  const [first, ...rest] = content.split("\n");
  const line = first.trim();
  const letters = Array.from(line);
  const suggested = letters.length > 24 ? letters.slice(0, 23).join("") + "…" : line;
  const title = headline.trim() || suggested;
  // Keep the entire message when a generated heading is shortened or overridden.
  const body = title === line && rest.length ? rest.join("\n").trim() : content;
  return { tab, title, body };
}

export function withLauncherNews(document, article) {
  const { content } = document;
  const entries = content.entries.map((entry) => entry.key === "deuterium_ix"
    ? { ...entry, news: [article, ...(entry.news || [])] }
    : entry);
  return { ...document, content: { ...content, entries } };
}

export function launcherDate() {
  return new Intl.DateTimeFormat("en-US", {
    month: "2-digit", day: "2-digit", timeZone: "Asia/Shanghai",
  }).format(new Date());
}
