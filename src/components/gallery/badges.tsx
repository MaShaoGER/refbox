import * as React from "react";
import { Globe2, Lock, Star, Users } from "lucide-react";
import type { PromptCategory, Visibility } from "@/types/api";
import { cn } from "@/lib/utils";
import { useCategoryCatalog } from "@/components/category-catalog";
import { VISIBILITY_META } from "@/components/labels";
import { Badge, type BadgeProps } from "@/components/ui/badge";

export function CategoryPill({
  category,
  className,
  variant = "solid",
  showEn = true,
}: {
  category: PromptCategory;
  className?: string;
  variant?: BadgeProps["variant"];
  showEn?: boolean;
}) {
  const { meta: findMeta } = useCategoryCatalog();
  const meta = findMeta(category);
  return (
    <Badge variant={variant} size="sm" className={cn("gap-1.5", className)}>
      <span className="size-1.5 shrink-0" style={{ backgroundColor: meta.color }} />
      {meta.zh}
      {showEn && meta.en && <span className="text-muted">{meta.en}</span>}
    </Badge>
  );
}

export function VisibilityIcon({ visibility, className }: { visibility: Visibility; className?: string }) {
  if (visibility === "PRIVATE") return <Lock className={className} />;
  if (visibility === "AUTH_ONLY") return <Users className={className} />;
  return <Globe2 className={className} />;
}

export function VisibilityBadge({
  visibility,
  className,
  showPublic = false,
  variant,
}: {
  visibility: Visibility;
  className?: string;
  showPublic?: boolean;
  variant?: BadgeProps["variant"];
}) {
  if (visibility === "PUBLIC" && !showPublic) return null;
  const v =
    variant ?? (visibility === "PRIVATE" ? "danger" : visibility === "AUTH_ONLY" ? "info" : "success");
  return (
    <Badge variant={v} size="sm" className={className}>
      <VisibilityIcon visibility={visibility} />
      {VISIBILITY_META[visibility].label}
    </Badge>
  );
}

export function FeaturedBadge({ className }: { className?: string }) {
  return (
    <Badge variant="accent" size="sm" className={cn("bg-g0", className)}>
      <Star className="fill-accent" />
      精选
    </Badge>
  );
}

export function NsfwBadge({ className }: { className?: string }) {
  return (
    <Badge variant="danger" size="sm" className={cn("bg-g0", className)}>
      NSFW
    </Badge>
  );
}
