import type { ReactNode } from "react";
import { ArrowLeft, House } from "lucide-react";

type AdminPageHeaderProps = {
  title: string;
  subtitle: ReactNode;
  children?: ReactNode;
  showAdminHome?: boolean;
};

export default function AdminPageHeader({
  title,
  subtitle,
  children,
  showAdminHome = true,
}: AdminPageHeaderProps) {
  const pathSegments =
    typeof window === "undefined"
      ? []
      : window.location.pathname.split("/").filter(Boolean);
  const isAdminSubpage = pathSegments[0] === "admin" && pathSegments.length > 2;
  const navigationHref = isAdminSubpage
    ? `/${pathSegments.slice(0, -1).join("/")}`
    : "/admin";
  const NavigationIcon = isAdminSubpage ? ArrowLeft : House;
  const navigationLabel = isAdminSubpage ? "Back" : "Admin home";

  return (
    <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="break-words text-3xl font-extrabold tracking-tight">
          {title}
        </h1>
        {subtitle && (
          <details className="mt-1 max-w-3xl text-sm text-[#665d73]">
            <summary className="w-fit cursor-pointer py-1 font-bold text-purple-800">
              About this page
            </summary>
            {subtitle}
          </details>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {showAdminHome && (
          <a
            className="inline-flex min-h-10 items-center gap-2 rounded-full bg-white px-4 font-bold text-purple-800"
            href={navigationHref}
          >
            <NavigationIcon size={17} />
            {navigationLabel}
          </a>
        )}
        {children}
      </div>
    </header>
  );
}
