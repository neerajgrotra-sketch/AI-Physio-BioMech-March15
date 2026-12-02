"use client";

// components/admin/ui.tsx
// The admin's colour tokens (mapped onto BRAND) and small shared controls, used by app/admin/page.tsx and the
// Movement Library (components/admin/library). Use these tokens, not new hard-coded colours.

import type React from "react";
import { BRAND } from "@/components/brand/brand";

export const C = {
  bg: BRAND.off, surface: BRAND.white, surfaceHover: "#F1F2F8",
  border: BRAND.border, borderFocus: BRAND.violet,
  text: BRAND.ink, textMuted: BRAND.ink3, textDim: BRAND.ink4,
  green: "#16A34A", greenDim: "rgba(22,163,74,0.10)",
  blue: BRAND.violet, blueDim: "rgba(108,99,255,0.10)",
  orange: "#D97706", orangeDim: "rgba(217,119,6,0.10)",
  red: "#DC2626", redDim: "rgba(220,38,38,0.08)",
  purple: "#8B5CF6", purpleDim: "rgba(139,92,246,0.10)",
};

// ─── Shared UI Components ─────────────────────────────────────────────────────

export function Badge({ label, color }: { label: string; color: string }) {
  return <span style={{ display: "inline-block", padding: "2px 8px", borderRadius: 4, fontSize: 11, fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase" as const, color, background: color + "20", border: `1px solid ${color}40` }}>{label}</span>;
}
export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <div style={{ display: "flex", flexDirection: "column", gap: 6 }}><label style={{ fontSize: 12, fontWeight: 600, color: C.textMuted, letterSpacing: "0.04em", textTransform: "uppercase" as const }}>{label}</label>{children}{hint && <p style={{ fontSize: 11, color: C.textDim, margin: 0 }}>{hint}</p>}</div>;
}
export function Input({ value, onChange, type = "text", placeholder, min, max, step, style: s }: { value: string | number; onChange: (v: string) => void; type?: string; placeholder?: string; min?: number; max?: number; step?: number; style?: React.CSSProperties; }) {
  return <input type={type} value={value} placeholder={placeholder} min={min} max={max} step={step} onChange={e => onChange(e.target.value)} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 12px", color: C.text, fontSize: 14, fontFamily: "inherit", outline: "none", width: "100%", boxSizing: "border-box" as const, ...s }} onFocus={e => (e.target.style.borderColor = C.borderFocus)} onBlur={e => (e.target.style.borderColor = C.border)} />;
}
export function Textarea({ value, onChange, rows = 3, placeholder }: { value: string; onChange: (v: string) => void; rows?: number; placeholder?: string; }) {
  return <textarea value={value} rows={rows} placeholder={placeholder} onChange={e => onChange(e.target.value)} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 12px", color: C.text, fontSize: 13, fontFamily: "inherit", outline: "none", width: "100%", boxSizing: "border-box" as const, resize: "vertical" as const, lineHeight: 1.6 }} onFocus={e => (e.target.style.borderColor = C.borderFocus)} onBlur={e => (e.target.style.borderColor = C.border)} />;
}
export function Select({ value, onChange, children }: { value: string; onChange: (v: string) => void; children: React.ReactNode; }) {
  return <select value={value} onChange={e => onChange(e.target.value)} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 12px", color: C.text, fontSize: 14, fontFamily: "inherit", outline: "none", width: "100%", cursor: "pointer" }}>{children}</select>;
}
export function UnitToggle({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void; }) {
  return <div style={{ display: "flex", background: C.surface, border: `1px solid ${C.border}`, borderRadius: 6, overflow: "hidden", flexShrink: 0 }}>{options.map(opt => <button key={opt} onClick={() => onChange(opt)} style={{ background: value === opt ? C.blue : "transparent", color: value === opt ? "#fff" : C.textMuted, border: "none", padding: "6px 12px", fontSize: 12, fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}>{opt}</button>)}</div>;
}
export function Btn({ children, onClick, variant = "ghost", disabled, small, fullWidth }: { children: React.ReactNode; onClick?: () => void; variant?: "primary" | "ghost" | "danger" | "success"; disabled?: boolean; small?: boolean; fullWidth?: boolean; }) {
  const s = { primary: { bg: BRAND.grad, color: "#fff", border: "transparent" }, ghost: { bg: "transparent", color: C.text, border: C.border }, danger: { bg: "transparent", color: C.red, border: C.red + "60" }, success: { bg: C.green, color: "#fff", border: C.green } }[variant];
  return <button onClick={onClick} disabled={disabled} style={{ background: s.bg, color: s.color, border: `1px solid ${s.border}`, borderRadius: 6, padding: small ? "4px 10px" : "8px 16px", fontSize: small ? 12 : 13, fontWeight: 500, fontFamily: "inherit", cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.5 : 1, whiteSpace: "nowrap" as const, width: fullWidth ? "100%" : "auto" }}>{children}</button>;
}
export function SectionHeader({ title, action }: { title: string; action?: React.ReactNode }) {
  return <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14, borderBottom: `1px solid ${C.border}`, paddingBottom: 8 }}><h3 style={{ fontSize: 11, fontWeight: 700, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em", margin: 0 }}>{title}</h3>{action}</div>;
}
export function Toast({ msg, ok }: { msg: string; ok: boolean }) {
  return <div style={{ position: "fixed", bottom: 24, right: 24, zIndex: 300, background: ok ? C.greenDim : C.redDim, border: `1px solid ${ok ? C.green : C.red}40`, color: ok ? C.green : C.red, borderRadius: 8, padding: "12px 18px", fontSize: 13, fontWeight: 500, boxShadow: "0 4px 24px rgba(0,0,0,0.4)" }}>{ok ? "✓" : "✕"} {msg}</div>;
}

