window.__ModuleLoader__.load({
  id: '@xk8k/dsh-session-manager',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState } = React

    const NS = 'xk8k.session-manager'
    const API = '/dsh-session-manager/api'
    const MUTATION_HEADER = 'x-dsh-session-manager'
    const MUTATION_HEADER_VALUE = 'delete-v1'
    const CONTEXT_ICON_KEY = 'xk8k-session-manager.trash'
    const TOAST_TTL_MS = 2_000

    const ZH = {
      action: '删除会话',
      dialogTitle: '删除会话？',
      checking: '正在核对会话…',
      idLabel: '会话 ID',
      warning: '这会永久删除 DSH 中的会话记录，无法恢复。项目文件、Git 分支和附件不会受影响。',
      running: '先停止这个会话正在运行的任务。',
      activityHeading: '删除前会停止以下活动',
      activityTurn: '进行中的回合',
      activitySubagentOne: '{count} 个运行中的子智能体：{names}',
      activitySubagentOther: '{count} 个运行中的子智能体：{names}',
      activityJobOne: '{count} 个后台任务：{names}',
      activityJobOther: '{count} 个后台任务：{names}',
      activityScheduleOne: '{count} 条定时提醒：{names}',
      activityScheduleOther: '{count} 条定时提醒：{names}',
      activityOtherOne: '{count} 项其他活动（{kind}）',
      activityOtherOther: '{count} 项其他活动（{kind}）',
      activitySeparator: '、',
      descendants: '还会同时删除 {count} 个内部子会话。',
      cancel: '取消',
      delete: '删除会话',
      retry: '重试',
      errorForbidden: '没有权限删除会话。',
      errorUnsupported: '当前会话存储不支持安全删除。',
      errorStale: '会话状态已变化，请重试。',
      errorBusy: '会话仍在运行或写入，尚未删除。请稍后重试。',
      errorNotFound: '会话已不存在。',
      errorCorrupt: '会话数据无法通过校验，尚未删除。',
      errorExpired: '确认已失效，请重试。',
      errorNetwork: '无法连接 DSH，操作未执行。请重试。',
      errorPartial: '已删除 {deleted} 个内部子会话，但原会话尚未删除。请重试。',
      errorGeneric: '删除未完成。请检查会话状态后重试。',
      errorDeleteFailed: '删除会话文件时失败，未完成的部分没有被报告为成功。请重试。',
      errorReopenFailed: '会话当前无法被安全锁定，尚未删除。请重试。',
      deletingTitle: '正在删除会话',
      deletingMessage: '正在停止相关活动并清理会话记录，请不要关闭此页面。',
      toastTitle: '已删除“{title}”',
      toastChildren: '同时删除了 {count} 个内部子会话。',
      toastWarnings: '部分清理未完成：{warnings}',
      toastDismiss: '关闭通知',
      warningWorkspace: '工作区引用',
      warningProjection: '投影缓存',
      warningLock: '写入锁',
      warningDirectory: '会话目录',
      warningRefresh: '列表刷新',
      warningUnknown: '其他清理',
    }

    const EN = {
      action: 'Delete session',
      dialogTitle: 'Delete session?',
      checking: 'Checking the session…',
      idLabel: 'Session ID',
      warning: 'This permanently deletes the session record in DSH. It cannot be undone. Project files, Git branches, and attachments are unaffected.',
      running: 'The session’s running task will be stopped first.',
      activityHeading: 'Work that will be stopped before deletion',
      activityTurn: 'The turn in progress',
      activitySubagentOne: '{count} running subagent: {names}',
      activitySubagentOther: '{count} running subagents: {names}',
      activityJobOne: '{count} background job: {names}',
      activityJobOther: '{count} background jobs: {names}',
      activityScheduleOne: '{count} scheduled reminder: {names}',
      activityScheduleOther: '{count} scheduled reminders: {names}',
      activityOtherOne: '{count} other activity ({kind})',
      activityOtherOther: '{count} other activities ({kind})',
      activitySeparator: ', ',
      descendants: '{count} internal child session(s) will also be deleted.',
      cancel: 'Cancel',
      delete: 'Delete session',
      retry: 'Retry',
      errorForbidden: 'You do not have permission to delete this session.',
      errorUnsupported: 'The current session storage does not support safe deletion.',
      errorStale: 'The session changed. Try again.',
      errorBusy: 'The session is still running or writing, so it was not deleted. Try again later.',
      errorNotFound: 'The session no longer exists.',
      errorCorrupt: 'The session data failed validation and was left unchanged.',
      errorExpired: 'This confirmation has expired. Try again.',
      errorNetwork: 'Could not reach DSH. Nothing was deleted. Try again.',
      errorPartial: '{deleted} internal child session(s) were deleted, but the parent session was not deleted. Try again.',
      errorGeneric: 'The deletion did not finish. Check the session and try again.',
      errorDeleteFailed: 'Deleting the session files failed. The incomplete operation was not reported as successful. Try again.',
      errorReopenFailed: 'The session could not be locked safely, so it was not deleted. Try again.',
      deletingTitle: 'Deleting session',
      deletingMessage: 'Stopping related activity and cleaning up the session record. Do not close this page.',
      toastTitle: 'Deleted “{title}”',
      toastChildren: '{count} internal child session(s) were also deleted.',
      toastWarnings: 'Some cleanup did not finish: {warnings}',
      toastDismiss: 'Dismiss notification',
      warningWorkspace: 'workspace references',
      warningProjection: 'projection cache',
      warningLock: 'write lock',
      warningDirectory: 'session directory',
      warningRefresh: 'list refresh',
      warningUnknown: 'other cleanup',
    }

    const DIALOG_CSS = `
.dshsm-dialog {
  box-sizing: border-box;
  width: min(440px, calc(100vw - 32px));
  max-height: min(640px, calc(100dvh - 32px));
  margin: auto;
  padding: 24px;
  overflow: auto;
  pointer-events: auto;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-2);
  border: 0;
  border-radius: var(--dsw-radius-panel, 16px);
  box-shadow: var(--dsw-elevation-prominent);
  font-family: inherit;
  font-size: 13px;
  line-height: 20px;
}
.dshsm-dialog::backdrop {
  background: var(--dsw-alias-bg-mask-1);
  backdrop-filter: var(--dsw-mask-blur);
}
.dshsm-dialog h2 {
  margin: 0;
  font-size: 17px;
  line-height: 24px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.dshsm-dialog p { margin: 10px 0 0; }
.dshsm-dialog .dshsm-secondary { color: var(--dsw-alias-label-secondary); }
.dshsm-dialog .dshsm-warning { color: var(--dsw-alias-label-secondary); }
.dshsm-activities { margin-top: 10px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dshsm-activities > p { margin: 0; }
.dshsm-activities ul { margin: 6px 0 0; padding-left: 18px; }
.dshsm-activities li + li { margin-top: 2px; }
.dshsm-target { margin-top: 14px; }
.dshsm-target-title {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  font-size: 14px;
  font-weight: 600;
  line-height: 21px;
  overflow-wrap: anywhere;
}
.dshsm-target-id {
  margin-top: 3px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 17px;
  overflow-wrap: anywhere;
}
.dshsm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 22px;
}
.dshsm-button {
  min-height: 32px;
  padding: 6px 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md, 8px);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
  font: inherit;
  font-size: 13px;
  line-height: 20px;
}
.dshsm-button:hover { background: var(--dsw-alias-bg-layer-1); }
.dshsm-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dshsm-button-danger { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); font-weight: 600; }
.dshsm-button-danger:hover {
  background: var(--dsw-alias-interactive-bg-hover-danger, color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent));
}
.dshsm-button:disabled,
.dshsm-button[aria-disabled="true"] { opacity: 0.5; cursor: not-allowed; }
.dshsm-button:disabled:hover { background: transparent; }
.dshsm-progress { height: 4px; margin-top: 18px; overflow: hidden; border-radius: 999px; background: var(--dsw-alias-bg-layer-1); }
.dshsm-progress-bar { width: 45%; height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary); transform: translateX(-110%); }
.dshsm-toast {
  --dshsm-toast-accent: var(--dsw-alias-state-success-primary);
  position: fixed;
  left: 50%;
  top: 24px;
  z-index: 1000;
  box-sizing: border-box;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: max-content;
  max-width: min(640px, calc(100vw - 48px));
  padding: 12px 16px;
  transform: translateX(-50%);
  pointer-events: none;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-2);
  border: 1px solid var(--dsw-alias-border-l1);
  border-left: 3px solid var(--dshsm-toast-accent);
  border-radius: var(--dsw-radius-lg, 16px);
  box-shadow: var(--dsw-elevation-prominent);
  font-family: inherit;
  font-size: 14px;
  line-height: 22px;
  overflow-wrap: anywhere;
}
.dshsm-toast--warn { --dshsm-toast-accent: var(--dsw-alias-state-warn-primary); }
.dshsm-toast-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 16px;
  height: 16px;
  margin-top: 3px;
  color: var(--dshsm-toast-accent);
}
.dshsm-toast-title { font-weight: 600; }
.dshsm-toast-detail { margin-top: 2px; font-size: 13px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dshsm-toast-warn { color: var(--dshsm-toast-accent); }
.dshsm-toast-close {
  flex: none;
  margin: -1px -6px 0 0;
  padding: 2px 6px;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  font: inherit;
  font-size: 16px;
  line-height: 22px;
  opacity: 0.8;
  pointer-events: auto;
}
.dshsm-toast-close:hover { color: var(--dsw-alias-label-primary); opacity: 1; }
.dshsm-toast-close:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dshsm-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
@media (prefers-reduced-motion: no-preference) {
  .dshsm-dialog[open] { animation: dshsm-dialog-in 120ms ease-out; }
  @keyframes dshsm-dialog-in { from { opacity: 0; transform: translateY(4px) scale(0.985); } }
  .dshsm-progress-bar { animation: dshsm-progress 1.25s ease-in-out infinite; }
  @keyframes dshsm-progress { from { transform: translateX(-110%); } to { transform: translateX(280%); } }
  .dshsm-toast { animation: dshsm-toast-in 160ms ease-out, dshsm-toast-fade 1000ms ease 1000ms forwards; }
  @keyframes dshsm-toast-in { from { opacity: 0; transform: translate(-50%, -6px); } to { opacity: 1; transform: translate(-50%, 0); } }
  @keyframes dshsm-toast-fade { to { opacity: 0; visibility: hidden; } }
}
@media (prefers-reduced-motion: reduce) {
  .dshsm-progress-bar { transform: none; }
}
`

    let requestSeq = 0
    let request = null
    let capability = 'checking'
    let deleting = false
    let toast = null
    let toastSeq = 0
    let toastTimer = null
    const listeners = new Set()

    function announce() {
      for (const listener of [...listeners]) listener()
    }
    function subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
    function openDelete(sessionId, displayTitle) {
      request = { key: ++requestSeq, sessionId, displayTitle }
      announce()
    }
    function closeDelete() {
      if (request === null) return
      request = null
      announce()
    }
    function setDeleting(value) {
      if (deleting === value) return
      deleting = value
      announce()
    }
    function showToast(value) {
      toast = { ...value, key: ++toastSeq }
      if (toastTimer !== null) clearTimeout(toastTimer)
      toastTimer = setTimeout(() => {
        toastTimer = null
        toast = null
        announce()
      }, TOAST_TTL_MS)
      announce()
    }
    function closeToast() {
      if (toastTimer !== null) clearTimeout(toastTimer)
      toastTimer = null
      if (toast !== null) {
        toast = null
        announce()
      }
    }

    function selectCurrentTopLevel(state) {
      let session = Object.values(state.byId).find(row => (row.retainedBy?.mainView ?? 0) > 0)
      const seen = new Set()
      while (
        session
        && (session.origin === 'subagent' || session.origin === 'side')
        && session.parentId !== undefined
        && !seen.has(session.id)
      ) {
        seen.add(session.id)
        session = state.byId[session.parentId]
      }
      return session?.id
    }

    function eligibleSession(state, sessionId) {
      const summary = state?.byId?.[sessionId]
      if (
        !summary
        || summary.id !== sessionId
        || summary.blank
        || summary.placeholder
        || summary.origin === 'side'
        || summary.origin === 'subagent'
      ) return null
      return summary
    }

    function currentSessionIdOf(ctx) {
      try {
        return ctx.uiWorkspace?.mainReference?.sessionId
          ?? ctx.uiWorkspace?.selection?.getSnapshot?.()?.sessionId
          ?? ctx.sessions?.list?.getSnapshot?.()?.current
      } catch {
        return undefined
      }
    }

    function clearCurrentSession(ctx) {
      const workspace = ctx.uiWorkspace
      if (workspace && typeof workspace.clearMain === 'function') {
        try {
          workspace.clearMain()
        } catch {}
      } else if (workspace && typeof workspace.startSession === 'function') {
        try {
          workspace.startSession()
        } catch {}
      }
      if (ctx.sessions && typeof ctx.sessions.clear === 'function') {
        try {
          ctx.sessions.clear()
        } catch {}
      }
    }

    async function refreshAfterDelete(ctx) {
      const tasks = []
      if (typeof ctx.sessions?.refresh === 'function') {
        tasks.push(Promise.resolve().then(() => ctx.sessions.refresh()))
      }
      if (typeof ctx.workspaces?.refresh === 'function') {
        tasks.push(Promise.resolve().then(() => ctx.workspaces.refresh()))
      }
      await Promise.allSettled(tasks)
    }

    async function requestJson(route, options = {}) {
      let response
      try {
        response = await fetch(`${API}${route}`, {
          method: options.method ?? 'GET',
          headers: {
            Accept: 'application/json',
            ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
            ...(options.mutation ? { [MUTATION_HEADER]: MUTATION_HEADER_VALUE } : {}),
          },
          credentials: 'same-origin',
          ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
          ...(options.signal === undefined ? {} : { signal: options.signal }),
        })
      } catch (error) {
        if (error?.name === 'AbortError') throw error
        const network = new Error('Network request failed')
        network.code = 'network-error'
        throw network
      }
      let payload = null
      try {
        payload = await response.json()
      } catch {
        // The code below reports a stable error; response text is never shown.
      }
      if (!response.ok || payload?.ok !== true) {
        const failure = new Error('DSH declined the request')
        failure.code = typeof payload?.code === 'string' ? payload.code : `http-${response.status}`
        failure.details = payload?.details
        failure.status = response.status
        throw failure
      }
      return payload.result
    }

    function errorTranslationKey(error) {
      switch (error?.code) {
        case 'forbidden':
        case 'unauthorized':
          return 'errorForbidden'
        case 'unsupported-storage':
        case 'unsupported-cache':
        case 'unsafe-artifact-path':
        case 'unknown-session-files':
        case 'non-jsonl-storage':
          return 'errorUnsupported'
        case 'preview-stale':
          return 'errorStale'
        case 'session-busy':
        case 'writer-unsupported':
        case 'agent-still-registered':
          return 'errorBusy'
        case 'session-not-found':
          return 'errorNotFound'
        case 'session-corrupt':
        case 'session-unreadable':
        case 'artifact-mismatch':
        case 'artifact-unreadable':
          return 'errorCorrupt'
        case 'artifact-delete-failed':
          return 'errorDeleteFailed'
        case 'preview-expired':
        case 'invalid-preview':
          return 'errorExpired'
        case 'session-reopen-failed':
          return 'errorReopenFailed'
        case 'network-error':
          return 'errorNetwork'
        case 'partial-failure':
          return 'errorPartial'
        default:
          return 'errorGeneric'
      }
    }

    function errorMessage(t, error) {
      const key = errorTranslationKey(error)
      if (key === 'errorPartial') {
        const details = error.details ?? {}
        return t(key, {
          deleted: Array.isArray(details.deletedIds) ? details.deletedIds.length : 0,
        })
      }
      return t(key)
    }

    function activityLine(activity, t) {
      const items = Array.isArray(activity?.items) ? activity.items : []
      const names = items.map(item => item.label || item.id).join(t('activitySeparator'))
      const count = items.length || 1
      const plural = count === 1 ? 'One' : 'Other'
      switch (activity?.kind) {
        case 'turn':
          return t('activityTurn')
        case 'subagent':
          return t(`activitySubagent${plural}`, { count, names })
        case 'job':
          return t(`activityJob${plural}`, { count, names })
        case 'schedule':
          return t(`activitySchedule${plural}`, { count, names })
        default:
          return t(`activityOther${plural}`, { count, kind: String(activity?.kind ?? '') })
      }
    }

    function cleanupWarningText(t, code) {
      switch (code) {
        case 'workspace-references':
          return t('warningWorkspace')
        case 'projection-cache':
          return t('warningProjection')
        case 'session-lock-release':
          return t('warningLock')
        case 'session-directory':
          return t('warningDirectory')
        case 'session-list-refresh':
          return t('warningRefresh')
        default:
          return t('warningUnknown')
      }
    }

    function ToastGlyph({ warning }) {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 16,
        height: 16,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('circle', { cx: 8, cy: 8, r: 6.5 }),
      warning
        ? h('g', null,
          h('path', { d: 'M8 4.5v4.3' }),
          h('circle', { cx: 8, cy: 11.4, r: 0.75, fill: 'currentColor', stroke: 'none' }))
        : h('path', { d: 'M4.5 8 7 10.5 11.5 6' }),
      )
    }

    function ToastView({ t }) {
      const notice = React.useSyncExternalStore(subscribe, () => toast, () => toast)
      const warnings = Array.isArray(notice?.warnings) ? notice.warnings : []
      const warningText = warnings.map(code => cleanupWarningText(t, code)).join(t('activitySeparator'))
      const summary = notice === null
        ? ''
        : [
          t('toastTitle', { title: notice.title }),
          notice.descendantCount > 0 ? t('toastChildren', { count: notice.descendantCount }) : '',
          warnings.length > 0 ? t('toastWarnings', { warnings: warningText }) : '',
        ].filter(Boolean).join(' ')
      return h(React.Fragment, null,
        h('div', {
          className: 'dshsm-sr-only',
          role: 'status',
          'aria-live': 'polite',
          'aria-atomic': 'true',
        }, summary),
        notice === null ? null : h('div', {
          key: notice.key,
          className: `dshsm-toast${warnings.length > 0 ? ' dshsm-toast--warn' : ''}`,
        },
          h('span', {
            className: 'dshsm-toast-icon',
          }, h(ToastGlyph, { warning: warnings.length > 0 })),
          h('div', null,
            h('div', { className: 'dshsm-toast-title' }, t('toastTitle', { title: notice.title })),
            notice.descendantCount > 0
              ? h('div', { className: 'dshsm-toast-detail' }, t('toastChildren', { count: notice.descendantCount }))
              : null,
            warnings.length > 0
              ? h('div', { className: 'dshsm-toast-detail dshsm-toast-warn' },
                t('toastWarnings', { warnings: warningText }))
              : null,
          ),
          h('button', {
            type: 'button',
            className: 'dshsm-toast-close',
            'aria-label': t('toastDismiss'),
            onClick: closeToast,
          }, '×'),
        ),
      )
    }

    const TERMINAL_ERRORS = new Set([
      'forbidden',
      'unauthorized',
      'unsupported-storage',
      'unsupported-cache',
      'unsafe-artifact-path',
      'unknown-session-files',
      'non-jsonl-storage',
      'session-not-found',
      'session-corrupt',
    ])

    function canRetryPreview(error) {
      return !TERMINAL_ERRORS.has(error?.code)
    }

    function TrashIcon() {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 14,
        height: 14,
        fill: 'none',
        'aria-hidden': true,
        style: { display: 'block' },
      },
      h('path', { d: 'M2.75 4.5h10.5', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round' }),
      h('path', { d: 'M6 4.5V3.3c0-.44.36-.8.8-.8h2.4c.44 0 .8.36.8.8v1.2', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round' }),
      h('path', { d: 'm4.2 4.5.55 8.05c.04.55.5.95 1.05.95h4.4c.55 0 1.01-.4 1.05-.95l.55-8.05', stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round' }),
      h('path', { d: 'M6.6 7v3.6M9.4 7v3.6', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round' }),
      )
    }

    function DialogView({ entry, ctx, useSessions, t }) {
      const [phase, setPhase] = useState('checking')
      const [preview, setPreview] = useState(null)
      const [error, setError] = useState(null)
      const [attempt, setAttempt] = useState(0)
      const dialogRef = useRef(null)
      const viewedId = useSessions(selectCurrentTopLevel)
      const exists = useSessions(state => state.byId[entry.sessionId] !== undefined)

      useEffect(() => {
        const dialog = dialogRef.current
        if (!dialog) return undefined
        if (!dialog.open) dialog.showModal()
        return () => {
          if (dialog.open) dialog.close()
        }
      }, [entry.key])

      useEffect(() => {
        if (!exists && (phase === 'checking' || phase === 'confirm')) closeDelete()
      }, [exists, phase])

      useEffect(() => {
        if (phase === 'deleting') dialogRef.current?.focus()
      }, [phase])

      useEffect(() => {
        const controller = new AbortController()
        let active = true
        setPhase('checking')
        setPreview(null)
        setError(null)
        requestJson('/preview', {
          method: 'POST',
          mutation: true,
          body: { sessionId: entry.sessionId },
          signal: controller.signal,
        }).then((result) => {
          if (!active) return
          if (result?.token && result?.expiresAt) {
            setPreview(result)
            setPhase('confirm')
          } else {
            setError({ code: 'invalid-preview' })
            setPhase('error')
          }
        }).catch((failure) => {
          if (!active || failure?.name === 'AbortError') return
          setError(failure)
          setPhase('error')
        })
        return () => {
          active = false
          controller.abort()
        }
      }, [entry.key, attempt])

      function retry() {
        setError(null)
        setPreview(null)
        setPhase('checking')
        setAttempt(value => value + 1)
      }

      const title = entry.displayTitle || entry.sessionId

      async function confirm() {
        if (!preview || deleting || phase === 'deleting') return
        const wasCurrent = viewedId === entry.sessionId
        setDeleting(true)
        setError(null)
        setPhase('deleting')
        try {
          const result = await requestJson('/delete', {
            method: 'POST',
            mutation: true,
            body: { token: preview.token },
          })
          const current = currentSessionIdOf(ctx)
          const deletedIds = Array.isArray(result?.deletedIds) ? result.deletedIds : []
          const currentDeleted = current === undefined
            ? wasCurrent
            : current === entry.sessionId || deletedIds.includes(current)
          if (currentDeleted) clearCurrentSession(ctx)
          void refreshAfterDelete(ctx)
          showToast({
            title,
            descendantCount: typeof result?.descendantCount === 'number' ? result.descendantCount : 0,
            warnings: Array.isArray(result?.cleanupWarnings) ? result.cleanupWarnings : [],
          })
          closeDelete()
        } catch (failure) {
          if (failure?.code === 'partial-failure') void refreshAfterDelete(ctx)
          setError(failure)
          setPhase('error')
        } finally {
          setDeleting(false)
        }
      }

      const activityItems = Array.isArray(preview?.activities) ? preview.activities : []
      const activityBlock = preview?.running
        ? h('div', { className: 'dshsm-activities', id: 'dshsm-activities', key: 'activities' },
          activityItems.length > 0
            ? h(React.Fragment, null,
              h('p', { key: 'activityHeading' }, t('activityHeading')),
              h('ul', { key: 'activityList' }, activityItems.map((activity, index) => h(
                'li',
                { key: `${activity.kind}-${index}` },
                activityLine(activity, t),
              ))))
            : h('p', { className: 'dshsm-secondary', key: 'running' }, t('running')))
        : null
      let content
      if (phase === 'checking') {
        content = [
          h('h2', { id: 'dshsm-title', key: 'title' }, t('dialogTitle')),
          h('p', { id: 'dshsm-description', className: 'dshsm-secondary', key: 'checking' }, t('checking')),
          h('div', { className: 'dshsm-actions', key: 'actions' },
            h('button', { type: 'button', className: 'dshsm-button', autoFocus: true, onClick: closeDelete }, t('cancel')),
            h('button', { type: 'button', className: 'dshsm-button dshsm-button-danger', disabled: true }, t('delete')),
          ),
        ]
      } else if (phase === 'confirm') {
        content = [
          h('h2', { id: 'dshsm-title', key: 'title' }, t('dialogTitle')),
          h('div', { className: 'dshsm-target', key: 'target' },
            h('div', { className: 'dshsm-target-title' }, title),
            h('div', { className: 'dshsm-target-id' }, `${t('idLabel')} ${entry.sessionId}`),
          ),
          h('p', { id: 'dshsm-description', className: 'dshsm-warning', key: 'warning' }, t('warning')),
          activityBlock,
          preview?.descendantCount > 0
            ? h('p', { className: 'dshsm-secondary', key: 'children' }, t('descendants', { count: preview.descendantCount }))
            : null,
          h('div', { className: 'dshsm-actions', key: 'actions' },
            h('button', { type: 'button', className: 'dshsm-button', autoFocus: true, onClick: closeDelete }, t('cancel')),
            h('button', { type: 'button', className: 'dshsm-button dshsm-button-danger', onClick: confirm }, t('delete')),
          ),
        ]
      } else if (phase === 'deleting') {
        content = [
          h('h2', { id: 'dshsm-title', key: 'title' }, t('deletingTitle')),
          h('p', { id: 'dshsm-description', className: 'dshsm-secondary', key: 'message' }, t('deletingMessage')),
          h('div', {
            className: 'dshsm-progress',
            role: 'progressbar',
            'aria-label': t('deletingTitle'),
            key: 'progress',
          }, h('div', { className: 'dshsm-progress-bar' })),
        ]
      } else if (phase === 'error') {
        const retryable = canRetryPreview(error)
        content = [
          h('h2', { id: 'dshsm-title', key: 'title' }, t('dialogTitle')),
          h('p', { id: 'dshsm-description', role: 'alert', key: 'error' }, errorMessage(t, error)),
          h('div', { className: 'dshsm-actions', key: 'actions' },
            h('button', {
              type: 'button',
              className: 'dshsm-button',
              autoFocus: !retryable,
              onClick: closeDelete,
            }, t('cancel')),
            retryable
              ? h('button', {
                type: 'button',
                className: 'dshsm-button',
                autoFocus: true,
                onClick: retry,
              }, t('retry'))
              : null,
          ),
        ]
      }

      const describedBy = phase === 'confirm' && activityBlock
        ? 'dshsm-description dshsm-activities'
        : 'dshsm-description'

      return h('dialog', {
        ref: dialogRef,
        className: 'dshsm-dialog',
        tabIndex: -1,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'dshsm-title',
        'aria-describedby': describedBy,
        'aria-busy': phase === 'deleting' ? 'true' : undefined,
        onCancel: (event) => {
          event.preventDefault()
          if (phase !== 'deleting') closeDelete()
        },
      }, content, h('div', {
        className: 'dshsm-sr-only',
        role: 'status',
        'aria-live': 'polite',
      }, phase === 'deleting' ? t('deletingMessage') : ''))
    }

    return {
      inject: ['slots', 'locale', 'uiWorkspace', 'sessions', 'workspaces'],
      apply(ctx) {
        const disposeLocale = [
          ctx.locale.register(NS, 'zh', ZH),
          ctx.locale.register(NS, 'en', EN),
        ]
        ctx.effect(() => () => {
          for (const dispose of disposeLocale) dispose()
        }, 'session-manager dictionaries')

        const subscribeLocale = listener => ctx.locale.subscribe(listener)
        const localeRevision = () => ctx.locale.getSnapshot().revision
        const t = ctx.locale.bind(NS)

        function useText() {
          React.useSyncExternalStore(subscribeLocale, localeRevision, localeRevision)
          return t
        }

        function DeleteDialogHost(props) {
          const entry = React.useSyncExternalStore(subscribe, () => request, () => request)
          const text = useText()
          return h(React.Fragment, null,
            h('style', { key: 'style' }, DIALOG_CSS),
            entry === null ? null : h(DialogView, {
              key: entry.key,
              entry,
              ctx,
              useSessions: props.useSessions,
              t: text,
            }),
            h(ToastView, { key: 'toast', t: text }),
          )
        }

        ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({
          name: 'contextMenu.icon',
          key: CONTEXT_ICON_KEY,
          id: 'xk8k-session-manager-trash',
        }, TrashIcon))

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'xk8k-session-delete-dialog',
          order: 900,
        }, DeleteDialogHost))

        const capabilitySnapshot = { subscribe, getSnapshot: () => capability }
        const deletingSnapshot = { subscribe, getSnapshot: () => deleting }

        ctx.inject(['contextMenus'], scoped => {
          scoped.effect(() => scoped.contextMenus.register({
            target: 'session',
            id: 'xk8k-session-manager.delete',
            order: 700,
            observe: () => [scoped.sessions.list, scoped.locale, capabilitySnapshot, deletingSnapshot],
            resolve: ({ sessionId, displayTitle }) => {
              const state = scoped.sessions.list.getSnapshot()
              const summary = eligibleSession(state, sessionId)
              if (!summary || capability !== 'ready') return []
              return [{
                id: 'delete',
                label: t('action'),
                icon: { key: CONTEXT_ICON_KEY },
                separatorBefore: true,
                afterContent: true,
                danger: true,
                disabled: deleting,
                run: () => {
                  if (deleting) return
                  const current = eligibleSession(scoped.sessions.list.getSnapshot(), sessionId)
                  if (!current) return
                  openDelete(sessionId, displayTitle || current.displayTitle || sessionId)
                },
              }]
            },
          }), 'session-manager delete menu')
        })

        const capabilityController = new AbortController()
        ctx.effect(() => () => {
          capabilityController.abort()
          request = null
          deleting = false
          if (toastTimer !== null) clearTimeout(toastTimer)
          toastTimer = null
          toast = null
          listeners.clear()
        }, 'session-manager capability request')

        void (async () => {
          try {
            const result = await requestJson('/status', { signal: capabilityController.signal })
            capability = result?.canDelete === true ? 'ready' : 'hidden'
          } catch (error) {
            if (error?.name !== 'AbortError') capability = 'hidden'
          }
          announce()
        })()
      },
    }
  },
})
