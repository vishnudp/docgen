/** The top of the pages that need no account: the public docs site, How to use, and the way to log in. */
export function PublicBar({ page }: { page: "login" | "guide" | "about" }) {
  return (
    <header className="topbar">
      <div className="brand"><span className="brand__mark" aria-hidden="true" /><span>Documentation pipeline</span></div>
      <nav className="topnav" aria-label="Main">
        <a href="/public/">Docs site</a>
        <a href="#about" aria-current={page === "about" ? "page" : undefined}>What it can do</a>
        <a href="#guide" aria-current={page === "guide" ? "page" : undefined}>How to use</a>
        <a href="#login" aria-current={page === "login" ? "page" : undefined}>Log in</a>
      </nav>
    </header>
  );
}
