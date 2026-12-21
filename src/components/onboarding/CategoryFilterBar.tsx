interface CategoryFilterBarProps {
  categories: { id: string; label: string }[];
  active: string;
  onChange: (id: string) => void;
  className?: string;
}

export function CategoryFilterBar({
  categories,
  active,
  onChange,
  className = "",
}: CategoryFilterBarProps) {
  return (
    <div
      data-testid="category-filter-bar"
      className={`flex min-w-0 max-w-full gap-3 overflow-x-auto overscroll-x-contain px-1 pb-1 scrollbar-hide ${className}`}
    >
      {categories.map((cat) => (
        <button
          key={cat.id}
          data-testid={`filter-${cat.id}`}
          aria-pressed={active === cat.id}
          onClick={() => onChange(cat.id)}
          className={`min-h-11 flex-shrink-0 rounded-full border px-5 py-2 font-body text-[15px] font-black transition-colors ${
            active === cat.id
              ? "bg-vyva-purple text-white border-vyva-purple"
              : "bg-white text-vyva-text-2 border-vyva-border"
          }`}
        >
          {cat.label}
        </button>
      ))}
    </div>
  );
}
