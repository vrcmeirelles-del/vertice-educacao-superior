import React from "react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { ArrowUpRight, ChevronDown, Menu, X } from "lucide-react";
import { Brand } from "./Brand";
import { company, publicPages } from "@/lib/consultancy";
import { supabase } from "@/lib/supabase";

const links = [
  { href: "/reitor", label: "Área da Direção" },
  { href: "/servicos.html", label: "Soluções" },
  { href: "/plataforma-ies", label: "Para sua IES" },
  { href: "/plataforma.html", label: "O painel" },
  { href: "/caso-real.html", label: "Caso real" },
];
// Secundários: no desktop ficam em "Mais" para o cabeçalho caber em 1366/1440 px; no menu recolhido aparecem na lista.
const moreLinks = [
  { href: "/extensao.html", label: "Extensão" },
  { href: "/aquisicoes", label: "Aquisições" },
  { href: "/metodo.html", label: "Nosso método" },
  { href: "/fundador.html", label: "Quem conduz" },
];
export default function PublicLayout({ children, portal = false }: { children: ReactNode; portal?: boolean }) {
  const [location] = useLocation();
  const current = (href: string) => location === href || location === href.replace(/\.html$/, "");
  const [open, setOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [logged, setLogged] = useState(false);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setLogged(Boolean(data.session)), () => undefined);
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setLogged(Boolean(s)));
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    setOpen(false);
    setMoreOpen(false);
    const page = publicPages.find(
      p => p.path === location.replace(/\.html$/, "")
    );
    if (page) document.title = page.title;
    if (window.location.hash) {
      requestAnimationFrame(() =>
        document
          .getElementById(decodeURIComponent(window.location.hash.slice(1)))
          ?.scrollIntoView({ block: "start" })
      );
    } else {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [location]);
  useEffect(() => {
    if (!open && !moreOpen) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); setMoreOpen(false); }
    };
    const outside = (e: PointerEvent) => {
      if (moreOpen && !(e.target as Element | null)?.closest?.(".corp-more")) setMoreOpen(false);
    };
    window.addEventListener("keydown", close);
    window.addEventListener("pointerdown", outside);
    return () => { window.removeEventListener("keydown", close); window.removeEventListener("pointerdown", outside); };
  }, [open, moreOpen]);
  return (
    <div className={`corporate-site${portal || ['/entrar','/redefinir-senha','/recuperar-senha','/gestor','/admin-ies','/painel-real','/reitor/reservado','/experience'].includes(location.replace(/\.html$/, '')) ? ' vertice-portal' : ''}`}>
      <a className="skip-link" href="#conteudo">
        Pular para o conteúdo
      </a>
      <header className="corp-header">
        <div className="corp-container corp-nav">
          <Link
            href="/"
            className="corp-brand-link"
            aria-label="Vértice Educação Superior, início"
          >
            <Brand />
          </Link>
          <button
            className="corp-menu-toggle"
            onClick={() => setOpen(v => !v)}
            aria-expanded={open}
            aria-controls="corp-navigation"
            aria-label={open ? "Fechar navegação" : "Abrir navegação"}
          >
            {open ? <X /> : <Menu />}
          </button>
          <nav
            id="corp-navigation"
            className={open ? "corp-navigation open" : "corp-navigation"}
            aria-label="Navegação empresarial"
          >
            {portal ? (
              <Link href="/">Site institucional</Link>
            ) : (<>
              {links.map(l => (
                <Link href={l.href} key={l.href} aria-current={current(l.href) ? "page" : undefined}>
                  {l.label}
                </Link>
              ))}
              <div className={moreOpen ? "corp-more open" : "corp-more"}>
                <button type="button" className="corp-more-toggle" aria-expanded={moreOpen} aria-controls="corp-more-panel"
                  onClick={() => setMoreOpen(v => !v)}>
                  Mais <ChevronDown size={15} aria-hidden="true" />
                </button>
                <div id="corp-more-panel" className="corp-more-panel">
                  {moreLinks.map(l => (
                    <Link href={l.href} key={l.href} aria-current={current(l.href) ? "page" : undefined}>
                      {l.label}
                    </Link>
                  ))}
                </div>
              </div>
            </>)}
            {!portal && <Link href="/demonstracao" className="corp-demo-link">
              Experimente a Vértice <ArrowUpRight size={15} />
            </Link>}
            <Link href={logged ? "/master" : "/entrar"} className="corp-button small">
              {logged ? "Meu painel" : "Entrar"} <ArrowUpRight size={15} />
            </Link>
            {!portal && <Link href="/contato.html" className="corp-demo-link">
              Vamos conversar <ArrowUpRight size={15} />
            </Link>}
          </nav>
        </div>
      </header>
      <main id="conteudo">{children}</main>
      <footer className="corp-footer">
        <div className="corp-container footer-main">
          <div className="footer-brand">
            <Brand />
            <p>{company.descriptor}</p>
            <strong>{company.slogan}</strong>
          </div>
          <div className="footer-links">
            <span>Explore</span>
            {links.map(l => (
              <Link href={l.href} key={l.href}>
                {l.label}
              </Link>
            ))}
            <Link href="/demonstracao">Experimente a Vértice</Link>
            <Link href="/guia.html">Guia e glossário</Link>
            <Link href={logged ? "/master" : "/entrar"}>{logged ? "Meu painel" : "Entrar"}</Link>
          </div>
          <div className="footer-note">
            <span>Uma atuação com responsabilidade</span>
            <p>
              Diagnóstico, planejamento e acompanhamento. Sem promessas de
              crescimento ou aprovação regulatória.
            </p>
            <Link href="/contato.html">
              Prepare uma conversa <ArrowUpRight size={16} />
            </Link>
          </div>
        </div>
        <div className="corp-container footer-bottom">
          <span>© {new Date().getFullYear()} Vértice Educação Superior</span>
          <span>Professor Virgílio Meirelles</span>
          <Link href="/privacidade.html">Privacidade e limites de uso</Link>
        </div>
      </footer>
    </div>
  );
}

export function PublicHeading({
  eyebrow,
  title,
  text,
}: {
  eyebrow: string;
  title: string;
  text: string;
}) {
  return (
    <section className="corp-page-head">
      <div className="corp-container">
        <span className="corp-eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{text}</p>
      </div>
    </section>
  );
}
export function ConsultCTA() {
  return (
    <section className="corp-cta">
      <div className="corp-container">
        <div>
          <span className="corp-eyebrow">UM PRIMEIRO PASSO BEM DEFINIDO</span>
          <h2>
            Qual decisão sua instituição
            <br />
            precisa tomar agora?
          </h2>
          <p>Comece por um recorte claro. O escopo vem antes da solução.</p>
        </div>
        <Link href="/contato.html" className="corp-button light">
          Preparar uma conversa <ArrowUpRight size={18} />
        </Link>
      </div>
    </section>
  );
}
