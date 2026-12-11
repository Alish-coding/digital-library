export default function Loading() {
  return (
    <div
      role="status"
      className="rounded-xl border bg-white p-6"
    >
      <p className="animate-pulse text-slate-500">
        در حال دریافت اطلاعات کتاب...
      </p>
    </div>
  );
}