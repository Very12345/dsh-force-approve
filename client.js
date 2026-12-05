window.__ModuleLoader__.load({
  id: 'dsh-force-approve',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect } = React

    /** Red-glow palette: strong enough to read as a warning action, still fine on light and dark themes. */
    const RED = 'rgba(255, 71, 71, 0.55)'
    const RED_SOFT = 'rgba(255, 71, 71, 0.28)'
    // The panel sits on its own dark surface, so inheriting the page's text
    // colour made the copy nearly invisible in a light theme. These must be
    // declared here: the styles object below references them.
    const PANEL_BG = '#1b1c20'
    const PANEL_FG = '#e8e9ed'
    const PANEL_MUTED = 'rgba(232,233,237,0.68)'

    const styles = {
      wrap: { position: 'relative', display: 'inline-flex', alignItems: 'center', marginRight: 'auto' },
      button: {
        display: 'inline-flex', alignItems: 'center', gap: 6,
        height: 28, padding: '0 12px', borderRadius: 999,
        border: `1px solid ${RED}`,
        background: 'linear-gradient(180deg, rgba(255,71,71,.16), rgba(255,71,71,.06))',
        color: 'inherit',
        font: 'inherit', fontSize: 12, fontWeight: 600, letterSpacing: '.02em',
        cursor: 'pointer', whiteSpace: 'nowrap',
        boxShadow: `0 0 0 1px ${RED_SOFT}, 0 0 10px ${RED_SOFT}, inset 0 0 8px rgba(255,71,71,.10)`,
        transition: 'box-shadow .18s ease, border-color .18s ease, transform .18s ease',
      },
      buttonActive: {
        boxShadow: `0 0 0 1px ${RED}, 0 0 16px ${RED}, inset 0 0 10px rgba(255,71,71,.16)`,
        transform: 'translateY(-1px)',
      },
      dot: {
        width: 6, height: 6, borderRadius: 999,
        background: '#ff4747', boxShadow: '0 0 6px #ff4747',
        display: 'inline-block',
      },
      panel: {
        position: 'absolute', bottom: 34, left: 0, zIndex: 40, width: 330,
        padding: 12, borderRadius: 12,
        border: `1px solid ${RED_SOFT}`,
        background: PANEL_BG, color: PANEL_FG,
        boxShadow: `0 10px 30px rgba(0,0,0,.45), 0 0 0 1px ${RED_SOFT}, 0 0 18px ${RED_SOFT}`,
      },
      label: { fontSize: 12, color: PANEL_MUTED, marginBottom: 6, display: 'block' },
      input: {
        width: '100%', minHeight: 64, resize: 'vertical',
        padding: 8, borderRadius: 8, boxSizing: 'border-box',
        border: '1px solid rgba(232,233,237,.24)',
        background: 'transparent', color: PANEL_FG, font: 'inherit', fontSize: 12,
      },
      row: { display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 },
      primary: {
        height: 28, padding: '0 12px', borderRadius: 999,
        border: `1px solid ${RED}`,
        background: 'linear-gradient(180deg, rgba(255,71,71,.28), rgba(255,71,71,.12))',
        color: '#ffd9d9', font: 'inherit', fontSize: 12, fontWeight: 600, cursor: 'pointer',
        boxShadow: `0 0 10px ${RED_SOFT}`,
      },
      ghost: {
        height: 28, padding: '0 12px', borderRadius: 999,
        border: '1px solid rgba(232,233,237,.24)',
        background: 'transparent', color: PANEL_MUTED, font: 'inherit', fontSize: 12, cursor: 'pointer',
      },
      hint: { marginTop: 8, fontSize: 11, color: PANEL_MUTED, lineHeight: 1.5 },
    }

    function ForceApprove(props) {
      const sessionId = props?.sessionId
      const [open, setOpen] = useState(false)
      const [hover, setHover] = useState(false)
      const [text, setText] = useState('')
      const [busy, setBusy] = useState(false)
      const [result, setResult] = useState('')

      // Only one dock panel open at a time, otherwise the two overlap.
      const PANEL_EVENT = 'dsh-dock-panel-open'
      const togglePanel = () => {
        window.dispatchEvent(new CustomEvent(PANEL_EVENT, { detail: 'force-approve' }))
        setOpen((v) => !v)
        setResult('')
      }
      useEffect(() => {
        const onOther = (event) => { if (event.detail !== 'force-approve') setOpen(false) }
        window.addEventListener(PANEL_EVENT, onOther)
        return () => window.removeEventListener(PANEL_EVENT, onOther)
      }, [])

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
          style: { ...styles.button, ...(hover || open ? styles.buttonActive : {}) },
          title: '让辅助 AI 判断并注入授权，主 AI 下一轮直接执行',
          onMouseEnter: () => setHover(true),
          onMouseLeave: () => setHover(false),
          onClick: togglePanel,
        },
          h('span', { style: styles.dot }),
          '强行同意',
        ),
        open ? h('div', { style: styles.panel },
          h('label', { style: styles.label }, '要强行同意什么？（留空 = 让辅助 AI 自行判断）'),
          h('textarea', {
            style: styles.input,
            className: 'dsh-force-approve-input',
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

    // Placeholder colour cannot be set inline; inject one rule scoped to the panel.
    const styleTag = document.createElement('style')
    styleTag.textContent = '.dsh-force-approve-input::placeholder{color:rgba(232,233,237,.42)}'
    document.head.appendChild(styleTag)

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'force-approve',
          // Lowest order in this dock: the built-in pills use 0 and 1, so a
          // negative order keeps this button leftmost in the row.
          order: -10,
          // No inject callback: the slot contract lists `sessionId` among its
          // standardProps, so it arrives on the component's props by itself.
          // Declaring inject overrode it with the callback's argument, which is
          // not the session id, and left the component with undefined.
        }, ForceApprove))
      },
    }
  },
})
