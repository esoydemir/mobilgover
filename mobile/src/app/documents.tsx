import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSession } from '../api/session';
import { useApi } from '../api/useApi';
import { Screen } from '../components/Screen';
import { Empty, ErrorBox, Loading } from '../components/states';
import { Chevron, FilterChip, Pill, PrimaryButton, Tap } from '../components/ui';
import { StatusTag } from '../components/premium';
import { DOC_STATUS, DOC_TYPE, fmtDay, issuerLine, type IssuerCheck } from '../features/documents';
import { C, type } from '../theme';

type Doc = { id: string; docType: string; title: string; siteName: string | null; equipmentName: string | null; status: string; validUntil: string | null; versionCount: number;
  pendingReview: boolean; expiring: boolean; endKind?: 'dated' | 'none' | 'unknown'; infoNeeded?: boolean; latestRejection?: { version: number; reason: string } | null; sharedReadOnly: boolean; issuerCheck: IssuerCheck;
  serviceOrigin: { requestTitle: string; taskTitle: string | null; siteName: string; providerName: string } | null };

/** Document vault: licences, certificates, reports. An upload is valid only after someone else reviewed it. */
export default function DocumentsRoute() {
  const { company } = useSession();
  const [filter, setFilter] = useState<string | null>(null);
  const q = useApi<Doc[]>(company ? `/companies/${company.id}/documents${filter ? `?filter=${filter}` : ''}` : null);
  const order = ['expired', 'unreviewed', 'rejected', 'file_pending', 'no_file', 'internally_reviewed', 'issuer_verified'];
  const docs = [...(q.data ?? [])].sort((a, b) => (order.indexOf(a.status) - (a.expiring ? 0.5 : 0)) - (order.indexOf(b.status) - (b.expiring ? 0.5 : 0)));
  return (
    <Screen title="Belge kasası" titleEn="Document vault" gap={11} onRefresh={q.reload} refreshing={q.loading}>
      <PrimaryButton testID="doc-new" label="Belge ekle" onPress={() => router.push('/documents/new')} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingRight: 8 }} style={{ flexGrow: 0 }}>
        {([[null, 'Tümü'], ['expiring', 'Yakında bitecek'], ['expired', 'Süresi doldu'], ['pending_review', 'İnceleme bekliyor'], ['rejected', 'Reddedildi'], ['no_file', 'Eksik (dosya yok)'], ['info_needed', 'Bilgi tamamlama']] as const).map(([k, l]) =>
          <FilterChip key={k ?? 'all'} testID={`doc-filter-${k ?? 'all'}`} label={l} px={11} active={filter === k} onPress={() => setFilter(k)} />)}
      </ScrollView>
      {q.error ? <ErrorBox message={q.error} onRetry={q.reload} /> : null}
      {!q.data && q.loading ? <Loading /> : null}
      {q.data?.length === 0 ? <Empty title={filter ? 'Bu filtreye uyan belge yok' : 'Henüz belge yok'} /> : null}
      {docs.map(d => {
        const st = DOC_STATUS[d.status] ?? DOC_STATUS.no_file!;
        return (
          <Tap key={d.id} testID={`doc-${d.id}`} onPress={() => router.push(`/documents/${d.id}`)} style={{ boxShadow: '0 10px 34px rgba(60,80,120,0.09)', borderRadius: 24, backgroundColor: C.card, padding: 14, gap: 8 }}>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <Pill label={st[0]} fg={st[1]} bg={st[2]} />
              {d.expiring ? <StatusTag tone="warn" label="Süresi yaklaşıyor" /> : null}
              {d.pendingReview && d.status !== 'unreviewed' ? <StatusTag tone="warn" label="Yeni sürüm incelemede" /> : null}
              {d.endKind === 'none' ? <StatusTag tone="idle" label="Süresiz" /> : null}
              {d.infoNeeded ? <StatusTag tone="warn" label="Tarih bilinmiyor" /> : null}
              {d.sharedReadOnly ? <StatusTag tone="idle" label="Paylaşıldı · yalnız okuma" /> : null}
            </View>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <Text style={[type(14, 600), { flex: 1 }]}>{d.title}</Text>
              <Chevron />
            </View>
            <Text style={type(11.5, 400, { color: C.t3 })}>
              {DOC_TYPE[d.docType] ?? d.docType} · {d.equipmentName ?? d.siteName ?? 'İşletme geneli'}
              {d.status === 'internally_reviewed' || d.status === 'issuer_verified' || d.status === 'expired' ? ` · geçerlilik sonu ${fmtDay(d.validUntil)}` : ''}
            </Text>
            {d.serviceOrigin ? <Text testID={`doc-origin-${d.id}`} style={type(11, 500, { color: C.info, lh: 1.4 })}>Servis raporu · {d.serviceOrigin.siteName} · {d.serviceOrigin.taskTitle ? `görev: ${d.serviceOrigin.taskTitle} · ` : ''}talep: {d.serviceOrigin.requestTitle}</Text> : null}
            {d.latestRejection ? <Text testID={`doc-rejection-${d.id}`} style={type(11, 500, { color: C.crit, lh: 1.4 })}>Son sürüm reddedildi: {d.latestRejection.reason}</Text> : null}
            {d.issuerCheck ? <Text testID={`doc-issuer-line-${d.id}`} style={type(11, 400, { color: C.t3, lh: 1.4 })}>{issuerLine(d.issuerCheck)}</Text> : null}
          </Tap>
        );
      })}
      <Text style={type(11.5, 400, { color: C.t3, lh: 1.45 })}>Durumlar ayrı tutulur: inceleme bekliyor, kurum içi incelendi, düzenleyen kurumdan doğrulandı, reddedildi, süresi doldu. Yükleme ya da kurum içi inceleme resmî geçerlilik doğrulaması değildir; GoverHub kurumu kendisi sorgulamaz.</Text>
    </Screen>
  );
}
