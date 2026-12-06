// ============================================================
// components/portal/ui.tsx — the patient portal's shared look (v0.60.0)
// ============================================================
// The landing page's light brand (components/brand/brand.tsx), in large,
// friendly type for patients of any age.
// ============================================================

import React from "react";
import { BRAND, BrandLogo } from "@/components/brand/brand";

export const P = {
  ...BRAND,
  green: "#16A34A", greenDim: "rgba(22,163,74,0.10)",
  amber: "#D97706", amberDim: "rgba(217,119,6,0.10)",
  red: "#DC2626", redDim: "rgba(220,38,38,0.08)",
  violetDim: "rgba(108,99,255,0.08)",
} as const;

export function Card({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return <div style={{ background: P.white, border: `1px solid ${P.border}`, borderRadius: 16, boxShadow: P.shadow, padding: 20, ...style }}>{children}</div>;
}

export function AuthFrame({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div style={{ minHeight: "100dvh", background: P.off, fontFamily: P.fontBody, color: P.ink, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ width: "100%", maxWidth: 420 }}>
        <div style={{ display: "flex", justifyContent: "center", marginBottom: 24 }}><BrandLogo size={36} href="/portal" /></div>
        <Card style={{ padding: 28 }}>
          <h1 style={{ fontFamily: P.fontHead, fontSize: 24, margin: "0 0 6px" }}>{title}</h1>
          {sub && <p style={{ color: P.ink3, margin: "0 0 20px", fontSize: 15, lineHeight: 1.5 }}>{sub}</p>}
          {children}
        </Card>
      </div>
    </div>
  );
}

export function Field({ label, ...rest }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label style={{ display: "block", marginBottom: 14 }}>
      <span style={{ display: "block", fontSize: 14, fontWeight: 600, color: P.ink2, marginBottom: 6 }}>{label}</span>
      <input {...rest} style={{ width: "100%", boxSizing: "border-box", padding: "12px 14px", fontSize: 16, borderRadius: 10, border: `1px solid ${P.border}`, background: P.white, color: P.ink, outline: "none" }} />
    </label>
  );
}

export function Button({ children, variant = "primary", style, ...rest }: { variant?: "primary" | "ghost" } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const primary = variant === "primary";
  return (
    <button {...rest} style={{
      width: "100%", padding: "13px 16px", fontSize: 16, fontFamily: 'inherit', fontWeight: 700, borderRadius: 12, cursor: rest.disabled ? "default" : "pointer",
      border: primary ? "none" : `1px solid ${P.border}`, background: primary ? P.grad : P.white, color: primary ? P.white : P.ink2,
      opacity: rest.disabled ? 0.6 : 1, boxShadow: primary ? P.glow : "none", ...style,
    }}>{children}</button>
  );
}

export function ErrorLine({ text }: { text: string | null }) {
  return text ? <div style={{ background: P.redDim, color: P.red, borderRadius: 10, padding: "10px 12px", fontSize: 14, marginBottom: 14 }}>{text}</div> : null;
}
