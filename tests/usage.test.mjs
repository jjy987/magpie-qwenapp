import assert from "node:assert/strict"
import test from "node:test"
import { join } from "node:path"
import { createQwenRuntime } from "../src/runtime.mjs"
import { successAuth } from "../src/cookie.mjs"

const AUTH = () => successAuth("tongyi_sso_ticket=test-ticket; tongyi_sso_ticket_hash=test-hash; XSRF-TOKEN=test-xsrf")

function runtimeFor(t, fetchImpl) {
  return createQwenRuntime({ fetchImpl, cacheRoot: join(process.cwd(), ".tmp-usage-test"), sleep: async () => {} })
}

function creditsResponse(payload = {}) {
  return new Response(JSON.stringify({
    httpCode: 200,
    success: true,
    data: {
      scopes: [
        { scope: "5H", usedPercent: 15, freqBalance: 82, freqTotal: 540, refreshAt: 1797842022000 },
        { scope: "WEEKLY", usedPercent: 6, freqBalance: 82, freqTotal: 1200, refreshAt: 1798428822000 },
      ],
      creditsRemain: true,
      totalBalance: 835,
      creditsDetail: [
        { entitlementCode: "free_credits", displayName: "体验积分", balance: 835, total: 2000, expireAt: 1798732799000 },
      ],
      ...payload,
    },
  }), { headers: { "content-type": "application/json" } })
}

test("usage 读取真实额度字段并映射 5H / WEEKLY / 余额", async (t) => {
  const calls = []
  const runtime = runtimeFor(t, async (input, init) => {
    calls.push({ url: String(input), init })
    return creditsResponse()
  })
  const usage = await runtime.usage(AUTH())
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, "https://member.qianwen.com/api/entitlement/credits/query")
  assert.equal(usage.balance, "835 积分")
  assert.equal(usage.windows.length, 3)
  const [five, weekly, detail] = usage.windows
  assert.equal(five.used, 15)
  assert.equal(five.amount, 82)
  assert.equal(five.limit, 540)
  assert.equal(five.resetsAt, "2026-12-21T08:33:42.000Z")
  assert.equal(weekly.used, 6)
  assert.equal(weekly.limit, 1200)
  assert.equal(detail.aside, true)
  assert.equal(detail.display, "835 / 2000 积分")
  assert.ok(!JSON.stringify(usage).includes("test-ticket"))
})

test("usage 上游 NOT_LOGIN 返回 signIn expired，不伪造数值", async (t) => {
  const runtime = runtimeFor(t, async () => new Response(JSON.stringify({
    httpCode: 401, success: false, errorCode: "NOT_LOGIN", errorMsg: "User not logged in",
  }), { headers: { "content-type": "application/json" } }))
  const usage = await runtime.usage(AUTH())
  assert.deepEqual(usage.windows, [])
  assert.equal(usage.signIn, "expired")
  assert.match(usage.error, /登录态已失效/)
})

test("usage 传输失败返回错误与空窗口", async (t) => {
  const runtime = runtimeFor(t, async () => { throw new Error("synthetic offline") })
  const usage = await runtime.usage(AUTH())
  assert.deepEqual(usage.windows, [])
  assert.match(usage.error, /额度读取失败/)
})
