import * as React from "react";
import { Globe2, Lock, Star, Users } from "lucide-react";
import type { PromptCategory, Visibility } from "@/types/api";
import { cn } from "@/lib/utils";
import { CATEGORY_META, VISIBILITY_META } from "@/components/labels";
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
  const meta = CATEGORY_META[category];
  return (
    <Badge variant={variant} size="sm" className={cn("gap-1.5", className)}>
      <span className={cn("size-1.5 rounded-full", meta.dot)} />
      {meta.zh}
      {showEn && <span className="text-ivory/50">{meta.en}</span>}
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
    <Badge variant={v} size="sm" className={cn("backdrop-blur-md", className)}>
      <VisibilityIcon visibility={visibility} />
      {VISIBILITY_META[visibility].label}
    </Badge>
  );
}

export function FeaturedBadge({ className }: { className?: string }) {
  return (
    <Badge variant="amber" size="sm" className={cn("bg-black/55 backdrop-blur-md", className)}>
      <Star className="fill-amber" />
      精选
    </Badge>
  );
}
