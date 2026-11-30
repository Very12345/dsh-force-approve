window.__ModuleLoader__.load({
  id: 'dsh-force-approve',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState } = React

    /** 插件上下文，在 apply 时捕获，供组件执行会话命令。 */
    let pluginCtx = null

    const styles = {
      wrap: { position: 'relative', display: 'inline-flex', alignItems: 'center' },
      button: {
        display: 'inline-flex', alignItems: 'center', gap: 6,
        height: 28, padding: '0 10px', borderRadius: 8,
        border: '1px solid var(--dsh-border, rgba(127,127,127,.35))',
        background: 'transparent', color: 'inherit',
        font: 'inherit', fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap',
      },
      panel: {
        position: 'absolute', bottom: 36, left: 0, zIndex: 40, width: 320,
        padding: 12, borderRadius: 10,
        border: '1px solid var(--dsh-border, rgba(127,127,127,.35))',
        background: 'var(--dsh-surface, #1b1b1f)', color: 'inherit',
        boxShadow: '0 8px 28px rgba(0,0,0,.35)',
      },
      label: { fontSize: 12, opacity: 0.75, marginBottom: 6, display: 'block' },
      input: {
        width: '100%', minHeight: 64, resize: 'vertical',
        padding: 8, borderRadius: 8, boxSizing: 'border-box',
        border: '1px solid var(--dsh-border, rgba(127,127,127,.35))',
        background: 'transparent', color: 'inherit', font: 'inherit', fontSize: 12,
      },
      row: { display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 },
      primary: {
        height: 28, padding: '0 12px', borderRadius: 8, border: '1px solid transparent',
        background: 'var(--dsh-accent, #3b82f6)', color: '#fff', font: 'inherit', fontSize: 12, cursor: 'pointer',
      },
      ghost: {
        height: 28, padding: '0 12px', borderRadius: 8,
        border: '1px solid var(--dsh-border, rgba(127,127,127,.35))',
        background: 'transparent', color: 'inherit', font: 'inherit', fontSize: 12, cursor: 'pointer',
      },
      hint: { marginTop: 8, fontSize: 11, opacity: 0.7, lineHeight: 1.5 },
    }

    function ForceApprove(props) {
      const sessionId = props?.sessionId
      const [open, setOpen] = useState(false)
      const [text, setText] = useState('')
      const [busy, setBusy] = useState(false)
      const [result, setResult] = useState('')

      async function submit() {
        setBusy(true)
        setResult('')
        try {
          // 走宿主路由：即使 slot 没给 sessionId，宿主也会挑当前活跃会话。
          const response = await fetch('/plugins/force-approve/apply', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ text: text.trim(), ...(sessionId ? { sessionId } : {}) }),
          })
          const data = await response.json()
          setResult(data?.ok ? '已注入授权，主助手下一轮会照做。' : `未通过：${data?.message ?? '未知原因'}`)
          if (data?.ok) setText('')
        } catch (error) {
          setResult(`失败：${String(error?.message ?? error)}`)
        } finally {
          setBusy(false)
        }
      }

      return h('div', { style: styles.wrap },
        h('button', {
          type: 'button',
          style: styles.button,
          title: '让辅助 AI 判断并注入授权，主 AI 下一轮直接执行',
          onClick: () => { setOpen((v) => !v); setResult('') },
        }, '强行同意'),
        open ? h('div', { style: styles.panel },
          h('label', { style: styles.label }, '要强行同意什么？（留空 = 让辅助 AI 自行判断）'),
          h('textarea', {
            style: styles.input,
            value: text,
            placeholder: '例：抬升电机是安全的，电压下降是正常现象',
            onChange: (e) => setText(e.target.value),
          }),
          h('div', { style: styles.row },
            h('button', { type: 'button', style: styles.ghost, onClick: () => { setOpen(false); setText(''); setResult('') } }, '取消'),
            h('button', { type: 'button', style: styles.primary, disabled: busy, onClick: submit }, busy ? '判定中…' : '强制同意'),
          ),
          result === '' ? null : h('div', { style: styles.hint }, result),
          h('div', { style: styles.hint }, '辅助 AI 走当前会话同一个模型；只在会伤害他人时否决。'),
        ) : null,
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        pluginCtx = ctx
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'force-approve',
          order: 30,
          inject: () => ({ props: ['sessionId'] }),
        }, ForceApprove))
      },
    }
  },
})
