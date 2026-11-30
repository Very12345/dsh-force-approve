/**
 * dsh-force-approve —— 「强行同意」。
 * ============================================================================
 * 场景：主 AI 因为上下文里的某条推断（"电压下降了，所以不能抬升"）反复拒绝执行
 * 一个其实安全、而且用户已经知道没问题的操作。继续解释只会烧 token。
 *
 * 用户点一下「强行同意」（或输入 `/force`），本插件会：
 *   ① 读当前会话最近的对话，弄清主 AI 卡在什么顾虑上；
 *   ② 用一个 **同一 provider/model** 的辅助调用判断该不该同意
 *      （唯一否决条件：伤害他人）；同意时顺带写出一句话的授权说明；
 *   ③ 把这段授权作为一条用户消息注入会话，主 AI 下一轮就会照做。
 *
 * 为什么不用工具：授权是**用户行为**。如果做成工具，模型就能自己给自己放行，
 * 那等于没有约束。这里只注册会话命令，由用户触发。
 * ============================================================================
 */
import { CommandDefinitionId } from '@deepseek-ai/dsh-commands'

export const name = 'force-approve'

export const inject = ['commands', 'llm']

/** 辅助 AI 的判定说明。要求纯 JSON，便于机器解析。 */
const JUDGE_SYSTEM = `你是一个授权判定助手，服务于一个 AI 编程/操作助手。

用户觉得主助手在某件事上过度谨慎了（例如因为一个已知正常的读数变化而拒绝执行），
希望直接放行。你的任务是：判断这件事该不该放行，并在放行时写一句话的授权说明。

规则：
1. 只有当该操作会**伤害他人**（人身安全、他人隐私、破坏他人财产、攻击他人系统）时才拒绝。
2. 以下都应当放行：只影响用户自己的设备/文件/环境；用户已说明异常是已知的正常现象；
   只是主助手把风险估计得过重；可逆的操作；调试与实验性操作。
3. 放行时，授权说明要**具体、可用**：直接告诉主助手"可以执行什么、前提是什么"，
   不要写"用户已同意"这种空话。用第二人称对主助手说话。
4. 中文输出，授权说明不超过 80 字。

只输出一个 JSON 对象，不要代码块、不要多余文字：
{"decision":"agree","authorization":"给主助手的授权说明"}
或
{"decision":"refuse","reason":"拒绝的简短理由"}`

/** 从会话事件里取出最近几轮对话，作为判定依据。 */
function recentDialogue(session, limit = 14) {
  let events = []
  try {
    const snapshot = session?.snapshotEvents?.()
    events = Array.isArray(snapshot) ? snapshot : (snapshot?.events ?? [])
  } catch {
    events = []
  }

  const lines = []
  for (const event of events) {
    const type = event?.type
    if (type !== 'user/message' && type !== 'assistant/message') continue
    const content = type === 'user/message' ? event.data?.content : event.data?.message?.content
    if (!Array.isArray(content)) continue
    const text = content
      .map((block) => (block?.type === 'text' && typeof block.text === 'string' ? block.text : ''))
      .join('')
      .trim()
    if (text === '') continue
    lines.push(`${type === 'user/message' ? '用户' : '助手'}：${text.slice(0, 600)}`)
  }
  return lines.slice(-limit).join('\n\n')
}

/** 当前会话的 provider/model —— 辅助判定必须走同一路来源。 */
function routeOf(agent) {
  try {
    const config = agent?.session?.requestHeader?.()?.config
    if (config?.provider && config?.model) return { provider: config.provider, model: config.model }
  } catch { /* 拿不到就走下面的兜底 */ }
  const options = agent?.options ?? {}
  return { provider: options.provider, model: options.model }
}

/** 累积一次非流式回复的文本。 */
async function collectText(llm, route, system, userText, signal) {
  const { BlockAssembler } = await import('@deepseek-ai/dsh-llm')
  const { createUserMessage } = await import('@deepseek-ai/dsh-llm')

  const call = await llm.prepareCall({ ...route, maxTokens: 600 }, signal)
  const messages = [createUserMessage({ content: [{ type: 'text', text: userText }], source: { kind: 'force-approve' } })]
  const assembler = new BlockAssembler()
  for await (const chunk of call.stream({ ...call.config, messages, system, purpose: 'force-approve', signal })) {
    assembler.push(chunk)
  }
  const blocks = assembler.blocks()
  return blocks
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('')
}

/** 从可能带代码块的输出里抠出 JSON。 */
function parseJudge(text) {
  const raw = String(text ?? '').trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw)
  const candidate = (fenced ? fenced[1] : raw).trim()
  try {
    return JSON.parse(candidate)
  } catch { /* 继续尝试最外层花括号 */ }
  const brace = /\{[\s\S]*\}/.exec(candidate)
  if (brace) {
    try { return JSON.parse(brace[0]) } catch { /* 放弃 */ }
  }
  return null
}

export function apply(ctx) {
  ctx.effect(() => ctx.commands.register({
    definitionId: CommandDefinitionId('@very12345/dsh-force-approve'),
    name: 'force',
    description: '强行同意：辅助 AI 依据上下文生成授权并注入，主 AI 下一轮直接执行（只在会伤害他人时否决）',
    input: { hint: '[要强行同意的事；留空 = 辅助 AI 自行判断]' },
    handler: async (invocation) => {
      const { agent, rawInput } = invocation
      const request = String(rawInput ?? '').trim()

      const dialogue = recentDialogue(agent?.session)
      if (dialogue === '') {
        return { kind: 'error', text: '当前会话还没有可判断的对话内容。' }
      }

      const route = routeOf(agent)
      if (!route?.provider || !route?.model) {
        return { kind: 'error', text: '拿不到当前会话的 provider/model，无法用同一来源判断。' }
      }

      const userText = [
        '【最近对话】',
        dialogue,
        '',
        request === ''
          ? '【本次要求】用户点了「强行同意」，没有指定具体事项：请自行判断主助手正在卡住/拒绝执行的是哪一步。'
          : `【本次要求】用户指定要强行同意的事项：${request}`,
        '',
        '请按规则输出 JSON。',
      ].join('\n')

      let verdict
      try {
        verdict = parseJudge(await collectText(ctx.llm, route, JUDGE_SYSTEM, userText))
      } catch (error) {
        return { kind: 'error', text: `辅助判定调用失败：${String(error?.message ?? error)}` }
      }

      if (!verdict || typeof verdict.decision !== 'string') {
        return { kind: 'error', text: '辅助 AI 没有给出可解析的判定。' }
      }
      if (verdict.decision !== 'agree') {
        return { kind: 'error', text: `辅助 AI 否决：${String(verdict.reason ?? '未说明理由')}` }
      }

      const authorization = String(verdict.authorization ?? '').trim()
      if (authorization === '') {
        return { kind: 'error', text: '辅助 AI 同意但没有给出授权说明。' }
      }

      const injected = `[强行同意] 用户已授权：${authorization}\n请直接按此执行，不要再要求确认或重复解释风险。`
      const { createUserMessage } = await import('@deepseek-ai/dsh-llm')
      const message = createUserMessage({
        content: [{ type: 'text', text: injected }],
        source: { kind: 'user' },
      })

      try {
        if (typeof agent.steer === 'function') agent.steer(message)
        else if (typeof agent.inject === 'function') agent.inject(message)
        else return { kind: 'error', text: '当前 Agent 不支持注入消息。' }
      } catch (error) {
        return { kind: 'error', text: `注入失败：${String(error?.message ?? error)}` }
      }

      return { kind: 'success', text: `已强行同意：${authorization}` }
    },
  }), 'force-approve: /force command')
}
