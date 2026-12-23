"use client";

import { createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { boardTree, createBoard, getBoards, type Board } from "../lib/api";
import { useSession } from "../lib/auth";

const BoardContext = createContext<{ board: string | null; boards: Board[]; clearBoard: () => void }>({ board: null, boards: [], clearBoard: () => {} });
export const useBoard = () => useContext(BoardContext);

export function BoardShell({ children }: { children: ReactNode }) {
  const { user, demoEmail } = useSession();
  const router = useRouter();
  const path = usePathname().replace(/\/$/, "");
  const showTopics = ["", "/blog", "/blog/post", "/archive", "/tags"].includes(path);
  const [boards, setBoards] = useState<Board[]>([]);
  const [board, setBoard] = useState<string | null>(null);
  const [openBranches, setOpenBranches] = useState<Set<string>>(() => new Set());
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [parent, setParent] = useState("");
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const tree = boardTree(boards);
  const parents = new Set(boards.map(item => item.parent));
  const visibleKeys = new Set<string>();
  const visibleTree = tree.filter(item => {
    if (item.parent !== null && !(visibleKeys.has(item.parent) && openBranches.has(item.parent))) return false;
    visibleKeys.add(item.key);
    return true;
  });
  const selectedLabel = board === null ? "전체 글" : tree.find(item => item.key === board)?.path || "미분류";
  useEffect(() => {
    if (showTopics) getBoards().then(data => setBoards(data.items)).catch(() => setError("게시판 목록을 불러오지 못했습니다."));
  }, [showTopics]);

  function selectBoard(key: string | null) {
    setBoard(key);
    setExpanded(false);
    if (path !== "/blog") router.push("/blog");
  }
  function toggleBranch(key: string) {
    setOpenBranches(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }
  async function addBoard(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const created = await createBoard(name.trim(), parent || null, demoEmail);
      setOpenBranches(previous => {
        const next = new Set(previous);
        for (let key = created.parent; key; key = tree.find(item => item.key === key)?.parent ?? null) next.add(key);
        return next;
      });
      setBoards(prev => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      selectBoard(created.key); setName(""); setAdding(false); setError("");
    } catch { setError("게시판을 만들지 못했습니다. 이름을 확인해 주세요."); }
    finally { setSaving(false); }
  }
  if (!showTopics) return <>{children}</>;
  return <BoardContext.Provider value={{ board, boards, clearBoard: () => setBoard(null) }}><div className="board-layout">
    <nav className="board-nav" aria-label="게시판">
      <h2><button className="topics-desktop-toggle" type="button" aria-expanded={desktopOpen} aria-controls="topics-menu" onClick={() => setDesktopOpen(open => !open)}>Topics <span aria-hidden="true">{desktopOpen ? "▴" : "▾"}</span></button></h2>
      <button type="button" className="topics-toggle" aria-expanded={expanded} aria-controls="topics-menu" onClick={() => setExpanded(open => !open)}>
        <span>TOPICS</span><strong>{selectedLabel}</strong><span aria-hidden="true">{expanded ? "▴" : "▾"}</span>
      </button>
      <div id="topics-menu" className="topics-menu" data-desktop-open={desktopOpen} data-expanded={expanded}>
        <div className="board-links">
          <button type="button" aria-pressed={board === null} onClick={() => selectBoard(null)}>전체 글</button>
          {visibleTree.map(item => <div className="board-branch" key={item.key} style={{ paddingInlineStart: Math.min(4, item.depth) * 12 }}>
            <button type="button" title={item.path} aria-label={item.path} aria-pressed={item.key === board} onClick={() => selectBoard(item.key)}>{item.name}</button>
            {parents.has(item.key) && <button type="button" aria-label={`${item.path} 하위 게시판 ${openBranches.has(item.key) ? "접기" : "펼치기"}`} aria-expanded={openBranches.has(item.key)} onClick={() => toggleBranch(item.key)}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="m6 3.5 4.5 4.5L6 12.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg></button>}
          </div>)}
          <button type="button" aria-pressed={board === ""} onClick={() => selectBoard("")}>미분류</button>
        </div>
        {user.role === "admin" && <button className="nav-button" aria-expanded={adding} onClick={() => { setParent(board || ""); setAdding(!adding); }}>{adding ? "닫기" : "+ 게시판 만들기"}</button>}
        {user.role === "admin" && adding && <form onSubmit={addBoard}>
          <label>상위 게시판<select value={parent} onChange={event => setParent(event.target.value)}><option value="">없음 (최상위)</option>{tree.map(item => <option key={item.key} value={item.key}>{item.path}</option>)}</select></label>
          <input aria-label="게시판 이름" placeholder="게시판 이름" maxLength={64} value={name} onChange={event => setName(event.target.value)} /><button className="button secondary" disabled={saving || !name.trim()}>만들기</button>
        </form>}
        {error && <small role="status">{error}</small>}
      </div>
    </nav>
    <div>{children}</div>
  </div></BoardContext.Provider>;
}
