import { useState, type ComponentProps } from 'react'
import type { FeedbackCategory, FeedbackPost, FeedbackStatus, ID, Member } from '../../types'
import { FEEDBACK_STATUSES } from '../../types'
import { useAppStore } from '../../store/useAppStore'
import { Badge } from '../components/Badge'
import { Modal } from '../components/Modal'

type Tone = NonNullable<ComponentProps<typeof Badge>['tone']>

const STATUS_LABEL: Record<FeedbackStatus, string> = {
  REQUESTED: '요청', PLANNED: '적용 대상', APPLIED: '적용', CLOSED: '종료',
}
const STATUS_TONE: Record<FeedbackStatus, Tone> = {
  REQUESTED: 'yellow', PLANNED: 'blue', APPLIED: 'green', CLOSED: 'gray',
}
const CATEGORY_LABEL: Record<FeedbackCategory, string> = { IMPROVEMENT: '기능개선', BUG: '오류' }
const CATEGORY_TONE: Record<FeedbackCategory, Tone> = { IMPROVEMENT: 'gray', BUG: 'red' }

const day = (iso: string) => iso.slice(0, 10)

type View = { kind: 'list' } | { kind: 'detail'; id: ID } | { kind: 'new' }

/** 우하단 플로팅 버튼 + 개선 요청 게시판 — 기능개선·오류 수집과 상태 관리 */
export function FeedbackWidget() {
  const store = useAppStore()
  const { data } = store
  const me = data.members.find((m) => m.id === data.loggedInMemberId)
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<View>({ kind: 'list' })
  if (!me) return null

  const posts = data.feedback
    .filter((f) => f.partId === me.partId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
  const requestedCount = posts.filter((p) => p.status === 'REQUESTED').length

  const close = () => { setOpen(false); setView({ kind: 'list' }) }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="개선 요청 게시판"
        title="개선 요청 게시판 — 기능개선·오류를 남겨주세요"
        className="fixed right-5 bottom-5 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-accent text-xl text-white shadow-pop transition-colors hover:bg-accent-strong"
      >
        💬
        {requestedCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-risk px-1 text-[11px] font-bold text-white ring-2 ring-surface">
            {requestedCount}
          </span>
        )}
      </button>
      {open && (
        <Modal title="개선 요청 게시판" onClose={close}>
          {view.kind === 'list' && (
            <BoardList posts={posts} onOpen={(id) => setView({ kind: 'detail', id })} onNew={() => setView({ kind: 'new' })} />
          )}
          {view.kind === 'detail' && (
            <PostDetail postId={view.id} me={me} onBack={() => setView({ kind: 'list' })} />
          )}
          {view.kind === 'new' && <NewPostForm onDone={() => setView({ kind: 'list' })} />}
        </Modal>
      )}
    </>
  )
}

function BoardList({ posts, onOpen, onNew }: {
  posts: FeedbackPost[]
  onOpen: (id: ID) => void
  onNew: () => void
}) {
  const [filter, setFilter] = useState<FeedbackStatus | 'ALL'>('ALL')
  const shown = filter === 'ALL' ? posts : posts.filter((p) => p.status === filter)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {(['ALL', ...FEEDBACK_STATUSES] as const).map((s) => (
          <button
            key={s}
            aria-label={`필터: ${s === 'ALL' ? '전체' : STATUS_LABEL[s]}`}
            onClick={() => setFilter(s)}
            className={`rounded-full px-2.5 py-0.5 text-xs transition-colors ${
              filter === s
                ? 'bg-accent font-semibold text-white'
                : 'font-medium text-ink-soft hover:bg-ink/6 hover:text-ink'
            }`}
          >
            {s === 'ALL' ? '전체' : STATUS_LABEL[s]}
          </button>
        ))}
        <button className="btn btn-primary ml-auto px-3 py-1 text-xs" onClick={onNew}>새 요청</button>
      </div>
      {shown.length === 0 ? (
        <p className="py-10 text-center text-sm text-ink-faint">
          등록된 요청이 없습니다. 기능개선 아이디어나 오류를 첫 글로 남겨주세요.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {shown.map((p) => (
            <li key={p.id}>
              <button
                onClick={() => onOpen(p.id)}
                className="flex w-full items-center gap-2 rounded-ctl px-1.5 py-2.5 text-left transition-colors hover:bg-sunken"
              >
                <Badge tone={CATEGORY_TONE[p.category]}>{CATEGORY_LABEL[p.category]}</Badge>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.title}</span>
                {p.replies.length > 0 && (
                  <span className="text-xs text-ink-faint">💬 {p.replies.length}</span>
                )}
                <Badge tone={STATUS_TONE[p.status]}>{STATUS_LABEL[p.status]}</Badge>
                <span className="hidden text-xs text-ink-faint sm:inline">
                  {p.authorName} · {day(p.createdAt)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function PostDetail({ postId, me, onBack }: { postId: ID; me: Member; onBack: () => void }) {
  const store = useAppStore()
  const [reply, setReply] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const post = store.data.feedback.find((f) => f.id === postId)
  if (!post) return <p className="py-8 text-center text-sm text-ink-faint">삭제된 글입니다.</p>

  const isLeader = me.role === 'LEADER' && me.partId === post.partId
  const canDeletePost = isLeader || post.authorId === me.id

  const act = (r: { ok: boolean } | { ok: false; error: string }) => {
    setNotice(!r.ok && 'error' in r ? r.error : null)
    return r.ok
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <button className="btn btn-ghost px-2 py-1 text-xs" onClick={onBack}>← 목록</button>
        {isLeader ? (
          <select
            aria-label="상태 변경"
            className="field ml-auto w-auto px-2 py-1 text-xs"
            value={post.status}
            onChange={(e) => act(store.setFeedbackStatus(post.id, e.target.value as FeedbackStatus))}
          >
            {FEEDBACK_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        ) : (
          <span className="ml-auto"><Badge tone={STATUS_TONE[post.status]}>{STATUS_LABEL[post.status]}</Badge></span>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={CATEGORY_TONE[post.category]}>{CATEGORY_LABEL[post.category]}</Badge>
          <h3 className="text-[15px] font-bold tracking-tight">{post.title}</h3>
        </div>
        <p className="text-xs text-ink-faint">{post.authorName} · {day(post.createdAt)}</p>
        <p className="text-sm whitespace-pre-wrap">{post.body}</p>
        {canDeletePost && (
          <div>
            <button
              className="btn btn-ghost px-2 py-0.5 text-xs text-risk-text"
              onClick={() => {
                if (window.confirm('이 글과 답글을 모두 삭제할까요?') && act(store.deleteFeedback(post.id))) onBack()
              }}
            >글 삭제</button>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2 border-t border-line pt-3">
        <p className="text-xs font-semibold text-ink-soft">답글 {post.replies.length}</p>
        {post.replies.map((r) => (
          <div key={r.id} className="rounded-ctl bg-sunken px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold">{r.authorName}</span>
              <span className="text-[11px] text-ink-faint">{day(r.createdAt)}</span>
              {(isLeader || r.authorId === me.id) && (
                <button
                  className="btn btn-quiet ml-auto h-5 w-5 rounded-full p-0 text-[10px]"
                  aria-label="답글 삭제"
                  onClick={() => act(store.deleteFeedbackReply(post.id, r.id))}
                >✕</button>
              )}
            </div>
            <p className="mt-0.5 text-sm whitespace-pre-wrap">{r.body}</p>
          </div>
        ))}
        <div className="flex items-start gap-2">
          <textarea
            aria-label="답글"
            className="field min-h-16 flex-1 text-sm"
            placeholder="진행 상황이나 의견을 남겨주세요"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
          />
          <button
            className="btn btn-primary px-3 py-1.5 text-xs"
            onClick={() => {
              if (act(store.addFeedbackReply(post.id, reply))) setReply('')
            }}
          >답글 등록</button>
        </div>
        {notice && <p className="text-xs text-risk-text">{notice}</p>}
      </div>
    </div>
  )
}

function NewPostForm({ onDone }: { onDone: () => void }) {
  const store = useAppStore()
  const [category, setCategory] = useState<FeedbackCategory>('IMPROVEMENT')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-xs font-semibold text-ink-soft">
        분류
        <select
          className="field w-auto text-sm font-normal"
          value={category}
          onChange={(e) => setCategory(e.target.value as FeedbackCategory)}
        >
          <option value="IMPROVEMENT">기능개선 요청</option>
          <option value="BUG">오류 신고</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold text-ink-soft">
        제목
        <input
          className="field text-sm font-normal"
          placeholder="한 줄로 요약해 주세요"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold text-ink-soft">
        내용
        <textarea
          className="field min-h-28 text-sm font-normal"
          placeholder="상황, 기대한 동작, 실제 동작을 적어주시면 반영이 빨라집니다"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      {notice && <p className="text-xs text-risk-text">{notice}</p>}
      <div className="flex justify-end gap-2">
        <button className="btn btn-ghost px-3 py-1.5 text-xs" onClick={onDone}>취소</button>
        <button
          className="btn btn-primary px-3 py-1.5 text-xs"
          onClick={() => {
            const r = store.createFeedback({ category, title, body })
            if (r.ok) onDone()
            else setNotice(r.error)
          }}
        >등록</button>
      </div>
    </div>
  )
}
