import { createContext, useContext, type ReactNode } from "react";

/**
 * Keeps a subtree on the app's pre-refresh look.
 *
 * The 2026-09 visual refresh is applied everywhere except the Commercial
 * Summary Dashboard, which stays exactly as it was. Wrapping a page in
 * <ClassicStyle> does two things:
 *  - shared UI components inside it skip their refreshed classes
 *    (`useModern` returns nothing), and
 *  - the `.classic-style` wrapper restores the original theme colours,
 *    radius and shadows through CSS variables (see index.css).
 * The wrapper is `display: contents`, so it adds no box and changes no layout.
 */
const ClassicContext = createContext(false);

export function ClassicStyle({ children }: { children: ReactNode }) {
  return (
    <ClassicContext.Provider value={true}>
      <div className="classic-style contents">{children}</div>
    </ClassicContext.Provider>
  );
}

/** The refreshed-look classes, or an empty string inside <ClassicStyle>. */
export function useModern(classes: string): string {
  return useContext(ClassicContext) ? "" : classes;
}
