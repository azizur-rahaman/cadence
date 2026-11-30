"use client";

import type { ComponentType } from "react";
import { PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { cn } from "@/lib/utils";

export interface SidebarItem<T extends string> {
  id: T;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

interface AppSidebarProps<T extends string> {
  teamId: string;
  teamName: string;
  items: Array<SidebarItem<T>>;
  activeId: T;
  onSelect: (id: T) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function AppSidebar<T extends string>({
  teamId,
  teamName,
  items,
  activeId,
  onSelect,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: AppSidebarProps<T>) {
  const navContent = (isCompact: boolean) => (
    <div className="flex h-full flex-col">
      {/* Workspace Header */}
      <div
        className={cn(
          "flex items-center gap-2.5 border-b border-border px-3 py-3.5",
          isCompact && "justify-center px-2",
        )}
      >
        <Avatar name={teamName} seed={teamId} size="md" shape="square" />
        {!isCompact ? (
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold leading-5 text-text">{teamName}</div>
            <div className="truncate text-xs leading-4 text-text-subtlest">Level 10 Team</div>
          </div>
        ) : null}
      </div>

      {/* Primary Section Navigation */}
      <div className="flex-1 overflow-y-auto px-2 py-3">
        {!isCompact ? (
          <div className="px-2.5 pb-1.5 text-[11px] font-bold uppercase tracking-[0.04em] text-text-subtlest">
            Operating Rhythm
          </div>
        ) : null}
        <nav aria-label="Team workspace sections" className="space-y-0.5">
          {items.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                title={isCompact ? item.label : undefined}
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  onSelect(item.id);
                  onCloseMobile();
                }}
                className={cn(
                  "relative flex h-9 w-full items-center gap-2.5 rounded-sm px-2.5 text-sm transition-colors duration-150",
                  isCompact && "justify-center px-0",
                  active
                    ? "bg-brand-subtle font-semibold text-brand before:absolute before:bottom-1.5 before:left-0 before:top-1.5 before:w-[3px] before:rounded-r-xs before:bg-brand"
                    : "font-medium text-text-subtle hover:bg-surface-hovered hover:text-text",
                )}
              >
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    active ? "text-brand" : "text-text-subtle",
                  )}
                  aria-hidden="true"
                />
                {!isCompact ? <span className="truncate">{item.label}</span> : null}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Desktop Collapse Toggle */}
      <div className="hidden border-t border-border p-2 lg:block">
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={isCompact ? "Expand sidebar" : "Collapse sidebar"}
          className={cn(
            "flex h-8 w-full items-center gap-2 rounded-sm px-2 text-xs font-medium text-text-subtle transition-colors hover:bg-surface-hovered hover:text-text",
            isCompact && "justify-center px-0",
          )}
        >
          {isCompact ? (
            <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
          ) : (
            <>
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              <span>Collapse sidebar</span>
            </>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden shrink-0 border-r border-border bg-surface-sunken transition-[width] duration-150 lg:block",
          collapsed ? "w-16" : "w-sidebar",
        )}
      >
        <div className="sticky top-header h-[calc(100vh-var(--header-height))]">
          {navContent(collapsed)}
        </div>
      </aside>

      {/* Mobile Off-Canvas Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-text/45"
            aria-hidden="true"
            onClick={onCloseMobile}
          />
          <aside className="relative z-50 flex w-sidebar max-w-[80vw] flex-col border-r border-border bg-surface shadow-overlay">
            <div className="flex items-center justify-end border-b border-border px-2 py-2">
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={onCloseMobile}
                className="flex h-8 w-8 items-center justify-center rounded-sm text-text-subtle hover:bg-surface-hovered hover:text-text"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{navContent(false)}</div>
          </aside>
        </div>
      ) : null}
    </>
  );
}
