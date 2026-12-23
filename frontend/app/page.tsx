"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useBoard } from "../components/board-shell";
import { getBlogPosts, type BlogPost } from "../lib/api";

export default function HomePage() {
  const { boards, clearBoard } = useBoard();
  const [posts, setPosts] = useState<BlogPost[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    getBlogPosts(3).then(data => setPosts(data.items)).catch(() => setFailed(true));
  }, []);

  return <main className="home-feed">
    <section className="home-intro" aria-labelledby="intro-title">
      <div className="eyebrow">About</div>
      <h1 id="intro-title">BigJade의 엔지니어링 노트</h1>
      <p>개발하고 운영하면서 만난 문제와 해결 과정을 기록합니다. 가족과 함께한 일상은 별도의 앨범에 담습니다.</p>
      <Link href="/about">블로그 소개 →</Link>
    </section>
    <section aria-labelledby="recent-title">
      <h2 id="recent-title">최신 글</h2>
      {failed ? <p>최신 글을 불러오지 못했습니다.</p> : posts === null ? <p>불러오는 중…</p> : posts.length === 0 ? <p>아직 공개된 글이 없습니다.</p> : <div className="list">
        {posts.map(post => <Link className="post-list-item" key={post.slug} href={`/blog/post?slug=${encodeURIComponent(post.slug)}`}>
          <span className="post-date">{post.published_at?.slice(0, 10)} · {boards.find(item => item.key === post.board)?.name ?? "미분류"}</span>
          <h3>{post.title}</h3><p>{post.summary}</p>
        </Link>)}
      </div>}
      <Link className="home-all" href="/blog" onClick={clearBoard}>전체 글 보기 →</Link>
    </section>
  </main>;
}
