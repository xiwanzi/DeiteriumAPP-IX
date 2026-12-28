package com.deuterium.app.uilab

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private val clockFormat = DateTimeFormatter.ofPattern("HH:mm", Locale.ROOT)

internal fun chatEpochMillis(value: String): Long =
    runCatching { Instant.parse(value).toEpochMilli() }.getOrNull()?.takeIf { it > 0 } ?: 0L

internal data class ChatCalendar(val zone: ZoneId, val today: LocalDate = LocalDate.now(zone)) {
    private fun local(at: Long) = Instant.ofEpochMilli(at).atZone(zone)

    fun time(at: Long) = if (at > 0) local(at).format(clockFormat) else ""

    private fun dayLabel(day: LocalDate): String = when {
        day == today -> "今天"
        day == today.minusDays(1) -> "昨天"
        day.year != today.year -> "${day.year}年${day.monthValue}月${day.dayOfMonth}日"
        else -> "${day.monthValue}月${day.dayOfMonth}日"
    }

    fun preview(at: Long): String {
        if (at <= 0) return ""
        val day = local(at).toLocalDate()
        return if (day == today) time(at) else dayLabel(day)
    }

    fun divider(previous: Long?, at: Long): String? {
        if (at <= 0) return null
        val day = local(at).toLocalDate()
        return when {
            previous == null || previous <= 0 || local(previous).toLocalDate() != day ->
                "${dayLabel(day)} ${time(at)}"
            at - previous > 300_000L -> time(at)
            else -> null
        }
    }
}

// Date rows have string keys, leaving the original Long keys for avatar positioning.
internal data class DirectChatRow(val line: ChatLine, val divider: String? = null) {
    val key: Any get() = if (divider == null) line.id else "stamp:${line.id}"
}

internal fun directChatRows(lines: List<ChatLine>, calendar: ChatCalendar, showDates: Boolean): List<DirectChatRow> =
    buildList {
        for (index in lines.indices.reversed()) {
            val line = lines[index]
            add(DirectChatRow(line))
            if (showDates) {
                calendar.divider(lines.getOrNull(index - 1)?.serverAt, line.serverAt)?.let {
                    add(DirectChatRow(line, it))
                }
            }
        }
    }
