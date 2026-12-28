package com.deuterium.app.uilab

import java.time.LocalDate
import java.time.ZoneId
import org.junit.Assert.*
import org.junit.Test

class ChatCalendarTest {
    private val zone = ZoneId.of("Asia/Shanghai")
    private val calendar = ChatCalendar(zone, LocalDate.of(2026, 12, 28))
    private fun line(id: Long, sentAt: String) =
        ChatLine(id, "A", "hello", false, serverAt = chatEpochMillis(sentAt))

    @Test fun midnightUsesLocalDayAndKeepsStableMessageKeys() {
        val lines = listOf(
            line(1, "2026-12-27T15:59:59Z"), line(2, "2026-12-27T16:00:00Z"),
            line(3, "2026-12-28T00:05:00+08:00"), line(4, "2026-12-28T00:11:00+08:00")
        )
        val rows = directChatRows(lines, calendar, true)
        assertEquals(listOf("昨天 23:59", "今天 00:00", "00:11"), rows.asReversed().mapNotNull { it.divider })
        assertEquals(lines.asReversed(), rows.filter { it.divider == null }.map { it.line })
        assertEquals(rows.size, rows.map { it.key }.distinct().size)
        assertTrue(directChatRows(lines, calendar, false).none { it.divider != null })
    }

    @Test fun historyPrependMovesDividerAndInvalidTimeIsNeverToday() {
        val newer = line(2, "2026-02-02T03:04:00Z")
        val older = line(1, "2026-02-02T03:03:00Z")
        assertEquals("2月2日 11:04", directChatRows(listOf(newer), calendar, true).last().divider)
        assertEquals(listOf("2月2日 11:03"), directChatRows(listOf(older,newer), calendar, true).mapNotNull { it.divider })
        assertTrue(directChatRows(emptyList(), calendar, true).isEmpty())
        assertNull(calendar.divider(null, chatEpochMillis("invalid")))
        assertEquals("", calendar.preview(chatEpochMillis("")))
    }

    @Test fun contactLabelsFollowCalendarNotElapsedHours() {
        val at = chatEpochMillis("2026-12-27T16:01:00Z")
        assertEquals("00:01", calendar.preview(at))
        assertEquals("昨天", calendar.copy(today = calendar.today.plusDays(1)).preview(at))
        assertEquals("2025年12月28日", calendar.preview(chatEpochMillis("2025-12-28T01:00:00Z")))
        assertEquals("昨天", ChatCalendar(zone, LocalDate.of(2027,1,1)).preview(chatEpochMillis("2026-12-31T12:00:00Z")))
    }
}
