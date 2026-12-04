import { useMemo, useState } from 'react';
import { ClipboardList, Download, Printer } from 'lucide-react';
import { useEventContext } from './EventLayout';
import { buildReport, downloadTextFile, reportToCsv, slugify } from '../../lib/report';
import { Button } from '../../components/ui/Button';
import { Checkbox, InlineSelect } from '../../components/ui/form';
import { Badge, Card, EmptyState, PageHeader } from '../../components/ui/primitives';
import { CategoryIcon } from '../../components/icons/CategoryIcon';
import { useToast } from '../../components/ui/Toast';

export function ReportPage() {
  const { event, bundle } = useEventContext();
  const toast = useToast();
  const [categoryId, setCategoryId] = useState('all');
  const [includePending, setIncludePending] = useState(false);

  const sections = useMemo(
    () => buildReport(bundle, { categoryId, includePending }),
    [bundle, categoryId, includePending],
  );
  const total = new Set(sections.flatMap((s) => s.rows.map((r) => r.participantId))).size;
  const pendingTotal = bundle.participants.filter((p) => p.registration_status !== 'approved').length;

  function download() {
    const category = bundle.categories.find((c) => c.id === categoryId);
    const name = `relatorio-${slugify(event.name)}${category ? `-${slugify(category.name)}` : ''}.csv`;
    downloadTextFile(name, reportToCsv(sections));
    toast.success('Planilha baixada.');
  }

  return (
    <>
      <PageHeader
        title="Relatório"
        description="Nome, apelido e respostas às perguntas de cada brincadeira. Telefones não aparecem no relatório."
        actions={
          total > 0 && (
            <div className="flex flex-wrap gap-2 print:hidden">
              <Button variant="secondary" icon={<Printer className="size-5" aria-hidden />} onClick={() => window.print()}>
                Imprimir / PDF
              </Button>
              <Button icon={<Download className="size-5" aria-hidden />} onClick={download}>
                Baixar planilha
              </Button>
            </div>
          )
        }
      />

      {bundle.participants.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="size-8" aria-hidden />}
          title="Nada para relatar ainda"
          description="Quando houver participantes cadastrados, as respostas deles aparecem aqui."
        />
      ) : (
        <>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center print:hidden">
            <InlineSelect
              aria-label="Filtrar por brincadeira"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="sm:w-64"
            >
              <option value="all">Todas as brincadeiras</option>
              {bundle.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </InlineSelect>
            {pendingTotal > 0 && (
              <Checkbox
                label={`Incluir inscrições pendentes (${pendingTotal})`}
                checked={includePending}
                onChange={setIncludePending}
              />
            )}
            <span className="text-sm text-ink-soft sm:ml-auto">
              {total} {total === 1 ? 'pessoa' : 'pessoas'}
            </span>
          </div>

          <div className="space-y-5">
            {sections.map((section) => (
              <Card key={section.category?.id ?? 'none'} className="report-section !p-0 overflow-hidden">
                <div className="flex items-center gap-2 border-b border-cream-200 px-5 py-3">
                  {section.category && <CategoryIcon icon={section.category.icon} />}
                  <h2 className="text-lg font-extrabold">{section.category?.name ?? 'Sem brincadeira'}</h2>
                  <span className="text-sm text-ink-soft">
                    · {section.rows.length} {section.rows.length === 1 ? 'pessoa' : 'pessoas'}
                  </span>
                </div>
                {section.rows.length === 0 ? (
                  <p className="px-5 py-4 text-sm text-ink-soft">Ninguém inscrito nesta brincadeira.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-max text-left text-sm">
                      <thead className="bg-cream-50 text-xs text-ink-soft">
                        <tr>
                          <th scope="col" className="px-5 py-2.5 font-extrabold">Nome</th>
                          <th scope="col" className="px-3 py-2.5 font-extrabold">Apelido</th>
                          {section.fields.map((f) => (
                            <th key={f.id} scope="col" className="max-w-xs px-3 py-2.5 font-extrabold">
                              {f.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-cream-200">
                        {section.rows.map((row) => (
                          <tr key={row.participantId} className="align-top">
                            <td className="px-5 py-2.5 font-bold">
                              {row.fullName}
                              {row.pending && (
                                <span className="ml-2 print:hidden">
                                  <Badge tone="berry">Pendente</Badge>
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5">{row.nickname || <span className="text-ink-muted">—</span>}</td>
                            {row.answers.map((answer, i) => (
                              <td key={section.fields[i]!.id} className="max-w-xs whitespace-pre-wrap break-words px-3 py-2.5">
                                {answer || <span className="text-ink-muted">—</span>}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            ))}
          </div>
        </>
      )}
    </>
  );
}
