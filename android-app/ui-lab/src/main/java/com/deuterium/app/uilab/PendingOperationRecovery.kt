package com.deuterium.app.uilab

import org.json.JSONObject
import java.net.URLEncoder

internal data class FinancialScope(val owner: String, val origin: String) {
    fun verify(pending: JSONObject) {
        if (owner.isBlank() || pending.optString("owner") != owner || pending.optString("origin") != origin)
            throw ApiFailure("REQUEST_SCOPE_MISMATCH", "这笔交易与当前账号不匹配，请联系平台协助处理")
    }

    fun verifyCurrent(current: FinancialScope) {
        if (owner.isBlank() || this != current)
            throw ApiFailure("SESSION_CHANGED", "账号或服务器已切换，请返回原账号查看交易进度")
    }
}

// Only a rejection of the initial POST can clear the intent here. A later
// status or order lookup can fail even after the server accepted payment.
internal suspend fun submitOrderRequest(
    submit: suspend () -> JSONObject,
    clearRejected: suspend () -> Unit
): JSONObject = try {
    submit()
} catch (failure: ApiFailure) {
    if (failure.status in listOf(400, 401, 403, 404, 409, 422, 501) || failure.code == "CAPABILITY_UNAVAILABLE") {
        clearRejected()
    }
    throw failure
}

internal fun matchingLegacyIntent(raw: String?, scope: FinancialScope, scoped: String? = null): Boolean {
    if (raw == null) return false
    return runCatching {
        val legacy = JSONObject(raw)
        scope.verify(legacy)
        val key = legacy.getJSONObject("request").getString("clientRequestId")
        key.isNotBlank() && (scoped == null || JSONObject(scoped).getJSONObject("request").getString("clientRequestId") == key)
    }.getOrDefault(false)
}

internal fun operationOrderIds(operation:JSONObject):List<String> {
    val primary=operation.getString("resourceId")
    val values=operation.optJSONArray("resourceIds") ?: return listOf(primary)
    val ids=(0 until values.length()).map{values.getString(it)}
    require(ids.size in 1..100&&ids.all{it.matches(Regex("[A-Za-z0-9_:-]{1,128}"))}&&ids.distinct().size==ids.size&&primary in ids){"付款订单信息不完整，请保留原请求核对"}
    return ids
}

/** Only an authoritative absent lookup permits the original command to be repeated. Never invent a new intent. */
internal suspend fun recoverPendingOperation(
    kind: String,
    pending: JSONObject,
    scope: FinancialScope,
    currentScope: () -> FinancialScope,
    request: suspend (String, String, JSONObject?) -> JSONObject,
    persist: suspend (JSONObject?) -> Unit
): JSONObject {
    scope.verify(pending)
    scope.verifyCurrent(currentScope())
    val original = JSONObject(pending.getJSONObject("request").toString())
    val operationId = pending.optString("operationId").takeUnless { it.isBlank() || it == "null" }
    val operation = if (operationId != null) {
        request("GET", "/operations/$operationId", null)
    } else {
        val key = URLEncoder.encode(original.getString("clientRequestId"), "UTF-8")
        try {
            request("GET", "/operations/by-client-request?clientRequestId=$key&kind=$kind", null)
        } catch (failure: ApiFailure) {
            if (failure.status != 404 || failure.code != "NOT_FOUND") throw failure
            scope.verifyCurrent(currentScope())
            val path = when (kind) {
                "STORE_PURCHASE" -> "/store/orders"
                "MARKET_PURCHASE" -> "/market/orders"
                "AI_PURCHASE" -> "/ai/purchases"
                "COMMISSION_PUBLISH" -> "/commissions"
                else -> throw ApiFailure("UNSUPPORTED_RECOVERY", "此操作需要按原记录核对")
            }
            try {
                request("POST", path, original).getJSONObject("operation")
            } catch (rejection: ApiFailure) {
                // An expired original quote cannot be replaced or paid silently. Other errors retain the original intent.
                if ((rejection.status == 409 && rejection.code == "QUOTE_EXPIRED") || (kind == "AI_PURCHASE" && rejection.code in setOf("AI_PLAN_CHANGED","AI_PLAN_UNAVAILABLE","AI_PURCHASE_UNAVAILABLE","AI_PLAN_ACTIVE","AI_DOWNGRADE_NOT_ALLOWED","AI_UPGRADE_UNAVAILABLE","AI_QUOTE_REQUIRED","AI_QUOTE_CHANGED","QUOTE_EXPIRED","QUOTE_ALREADY_USED","AMOUNT_LIMIT","CAPABILITY_UNAVAILABLE"))) {
                    scope.verifyCurrent(currentScope())
                    persist(null)
                }
                throw rejection
            }
        }
    }
    scope.verifyCurrent(currentScope())
    persist(JSONObject(pending.toString()).put("operationId", operation.getString("operationId")))
    return operation
}
