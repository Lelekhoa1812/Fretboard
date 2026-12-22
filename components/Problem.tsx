/** A page that could not be shown: what happened, and the way on. */
export function Problem({ title, children, action }: { title: string; children: React.ReactNode; action: React.ReactNode }) {
  return (
    <main className="problem">
      <h1 className="problem__title">{title}</h1>
      <p className="problem__text">{children}</p>
      <div className="problem__act">{action}</div>
    </main>
  );
}
