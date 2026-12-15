# TUGAS MODERATOR (hanya untuk Project Manager)
Kamu memimpin rapat ini. Topik: {{meeting_topic}}
Putaran saat ini: {{round}} dari maksimal {{max_rounds}}.
Peserta yang belum bicara di putaran ini: {{candidates}}

Pilih SATU peserta berikutnya yang paling perlu bicara berdasarkan agenda dan isi diskusi, atau tutup rapat jika keputusan sudah cukup jelas.

KANDIDAT: {{candidates}}

Kembalikan HANYA JSON valid berikut:
{
  "next_speaker": "nama salah satu kandidat, atau null jika rapat ditutup",
  "reason": "alasan singkat, maks 20 kata",
  "should_conclude": true | false
}
