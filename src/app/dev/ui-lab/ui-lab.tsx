"use client";

import { useState } from "react";
import { NoteCard } from "@/components/home/note-card";
import { DateCard } from "@/components/dates/date-card";
import { DreamsScreen } from "@/components/dreams/dreams-screen";
import { StorageSection } from "@/components/spaces/storage-section";
import { TrashList } from "@/components/spaces/trash-list";
import { PageHeader } from "@/components/layout/page-header";
import { BottomNav } from "@/components/layout/bottom-nav";
import { ExpandableText } from "@/components/shared/expandable-text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

// Conteúdos extremos — usados só aqui, nunca em telas de produção.
const LONG_WORD = "Supercalifragilisticexpialidocious".repeat(8);
const LONG_URL = "https://exemplo.com/" + "caminho-sem-espacos/".repeat(20) + "?q=" + "x".repeat(120);
const EMOJI = "💗✨🌙🎉🥂🌊🏔️📸".repeat(30);
const PARAGRAPHS = Array.from({ length: 6 }, (_, i) =>
  `Parágrafo ${i + 1}. ` + "Um texto comprido de verdade, com várias frases para testar a leitura. ".repeat(6)).join("\n\n");
const TEXT_5000 = (PARAGRAPHS + "\n\n" + LONG_WORD + "\n" + LONG_URL + "\n" + EMOJI).padEnd(5000, " fim").slice(0, 5000);
const LONG_TITLE = "Um título muito, muito longo para uma memória que não deveria deformar nada " + LONG_WORD;
const NOW = "2026-12-01T12:00:00.000Z";

export function UiLab() {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-dvh">
      <main id="conteudo" className="container max-w-5xl px-safe pt-4 pb-nav space-y-10" data-testid="lab">
        <PageHeader eyebrow="Laboratório (dev)" title={LONG_TITLE} backHref="/" description={LONG_URL}
          actions={<Button size="icon" aria-label="Ação">+</Button>} />

        <section className="space-y-3" data-testid="notes">
          <h2 className="font-display text-2xl">Notas</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[TEXT_5000, LONG_WORD, LONG_URL, EMOJI, "Curta 💗"].map((content, i) => (
              <NoteCard key={i} viewerId="me" canWrite note={{
                id: `n${i}`, space_id: "s", user_id: i % 2 ? "me" : "other", content, mood: "love",
                likes_count: i, is_deleted: false, deleted_at: null, created_at: NOW, updated_at: NOW,
              }} />
            ))}
          </div>
        </section>

        <section className="space-y-3" data-testid="memories">
          <h2 className="font-display text-2xl">Memórias</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <DateCard key={i} date={{
                id: `d${i}`, title: i === 0 ? LONG_TITLE : `Memória ${i}`, description: i === 1 ? LONG_URL : TEXT_5000,
                location: LONG_WORD.slice(0, 80), rating: 9, happened_at: NOW, coverUrl: null, photoCount: 0,
                tags: [{ id: "t", name: LONG_WORD.slice(0, 60) }, { id: "u", name: "viagem" }],
              }} />
            ))}
          </div>
        </section>

        <section className="space-y-3" data-testid="detail">
          <h2 className="font-display text-2xl break-anywhere">{LONG_TITLE}</h2>
          <ExpandableText text={TEXT_5000} className="text-base leading-relaxed" />
          <ExpandableText text={TEXT_5000} lines={3} className="text-sm text-muted-foreground" />
        </section>

        <section data-testid="dreams">
          <DreamsScreen viewerId="me" canWrite dreams={[0, 1].map((i) => ({
            id: `dr${i}`, space_id: "s", couple_id: null, created_by: "me", title: LONG_TITLE, details: TEXT_5000,
            category: "viagem", status: "planejado", target_date: "2027-01-01", completed_at: null,
            is_deleted: false, deleted_at: null, created_at: NOW, updated_at: NOW,
          }))} />
        </section>

        <section data-testid="storage">
          <StorageSection spaceId="s" overview={{
            used: 1_900_000_000, limit: 2_147_483_648, reserved: 0, enforced: false, plan: "free", trashRetentionDays: 30,
            ratio: 0.88, alert: 75,
            categories: [
              { key: "photos", bytes: 1_200_000_000, files: 3200 }, { key: "thumbnails", bytes: 90_000_000, files: 3200 },
              { key: "videos", bytes: 500_000_000, files: 40 }, { key: "protected", bytes: 110_000_000, files: 12 },
            ],
            largest: [{ photoId: "p", dateId: "d", dateTitle: LONG_TITLE, bytes: 4_800_000, createdAt: NOW }],
          }} />
        </section>

        <section data-testid="trash">
          <TrashList spaceId="s" items={[
            { kind: "memory", id: "a", dateId: "a", title: LONG_TITLE, deletedAt: NOW, deletedByName: "Alguém", restoreUntil: "2026-12-31T12:00:00Z", canRestore: true },
            { kind: "photo", id: "b", dateId: "a", title: LONG_WORD, deletedAt: NOW, deletedByName: null, restoreUntil: NOW, canRestore: false },
          ]} />
        </section>

        <section className="space-y-3" data-testid="form">
          <label className="block space-y-1 text-sm">Título<Input defaultValue={LONG_TITLE} /></label>
          <label className="block space-y-1 text-sm">Descrição<Textarea defaultValue={PARAGRAPHS} /></label>
          <Button onClick={() => setOpen(true)} data-testid="open-dialog">Abrir diálogo</Button>
        </section>
      </main>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="dialog">
          <DialogHeader>
            <DialogTitle>{LONG_TITLE}</DialogTitle>
            <DialogDescription>Diálogo com conteúdo extremo.</DialogDescription>
          </DialogHeader>
          <ExpandableText text={TEXT_5000} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={() => setOpen(false)}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BottomNav canWrite />
    </div>
  );
}
