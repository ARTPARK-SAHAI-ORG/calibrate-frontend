// The two buttons above every list of evaluators. Adding an existing one is
// indigo and creating a new one is emerald, so they read apart.
const BASE =
  "h-9 md:h-10 px-3 md:px-4 rounded-md text-sm md:text-base font-medium border cursor-pointer transition-colors flex-shrink-0";

export function AddEvaluatorsButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      data-tour="evaluators-add"
      onClick={onClick}
      className={`${BASE} bg-indigo-500/12 border-indigo-500/45 text-indigo-950 dark:text-indigo-100 hover:bg-indigo-500/22 dark:hover:bg-indigo-500/18`}
    >
      Add evaluators
    </button>
  );
}

export function CreateEvaluatorButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${BASE} bg-emerald-500/12 border-emerald-500/45 text-emerald-950 dark:text-emerald-100 hover:bg-emerald-500/22 dark:hover:bg-emerald-500/18`}
    >
      Create evaluator
    </button>
  );
}
