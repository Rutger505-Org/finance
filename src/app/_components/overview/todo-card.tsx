import { Card, CardContent } from "@/components/ui/card";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

export interface Todo {
  key: string;
  text: ReactNode;
  /** Short verb shown on the right, e.g. "Toewijzen". */
  action: string;
  /** What opens under it: the details and the way to do it. */
  body: ReactNode;
}

/** "Te doen": what needs doing now, each opening in place; nothing at all when there's nothing to do. */
export function TodoCard({ todos }: { todos: Todo[] }) {
  if (todos.length === 0) return null;
  return (
    <Card>
      <CardContent className="space-y-1 py-4 text-sm">
        <p className="flex items-baseline justify-between">
          <span className="font-semibold">Te doen</span>
          <span className="text-muted-foreground text-xs">{todos.length === 1 ? "1 ding" : `${todos.length} dingen`}</span>
        </p>
        {todos.map((todo) => (
          <details key={todo.key} className="group border-t">
            <summary className="hover:bg-muted/50 -mx-2 my-0.5 flex cursor-pointer list-none items-center justify-between gap-4 rounded-md px-2 py-2 transition-colors [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2.5">
                <span className="size-2 shrink-0 rounded-full bg-amber-400" />
                {todo.text}
              </span>
              <span className="text-muted-foreground flex shrink-0 items-center gap-1.5">
                {todo.action}
                <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden />
              </span>
            </summary>
            <div className="pt-1 pb-3 pl-4.5 tabular-nums">{todo.body}</div>
          </details>
        ))}
      </CardContent>
    </Card>
  );
}
