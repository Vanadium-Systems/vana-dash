import { localized, type Localized } from '@/shared/lib/i18n'
import type { FeatureKey } from '@/shared/lib/types'

// Noutățile sunt un fișier static, completat la fiecare `/ship` (PLAN.md C5). Cea mai nouă
// intrare stă sus. `features` spune cui îi e utilă: o intrare apare doar omului care are cel
// puțin una dintre ele; listă goală = pentru toată lumea.

// Every entry is written in each language. `RELEASES` below is the list in the language of
// the interface.

interface ReleaseSource {
  publishedAt: string
  title: Localized
  body: Localized
  features: FeatureKey[]
}

export interface Release {
  /** Momentul publicării, ISO cu fus. Ce e după `updatesSeenAt` al omului e marcat „Nou”. */
  publishedAt: string
  title: string
  body: string
  features: FeatureKey[]
}

const SOURCES: ReleaseSource[] = [
  {
    publishedAt: '2026-12-23T14:55:00+02:00',
    title: { ro: 'Scoți un email din Spam', en: 'Take an email out of Spam' },
    body: {
      ro: 'În Spam ai acum „Nu e spam”, iar în Arhivă și în Coș „Mută în Inbox”: pe rând, în conversația deschisă și pentru mai multe selectate. Mutarea, arhivarea și ștergerea din listă iau acum toată conversația; înainte mutau doar ultimul mesaj, iar o conversație cu mai multe mesaje rămânea și în folderul vechi.',
      en: 'Spam now has “Not spam”, and Archive and Trash have “Move to Inbox”: on the row, in the open conversation and for several selected ones. Moving, archiving and deleting from the list now take the whole conversation; before, only the last message moved and a longer conversation also stayed in the old folder.',
    },
    features: ['email.view'],
  },
  {
    publishedAt: '2026-12-22T11:00:00+02:00',
    title: { ro: 'Mai multe categorii în Email', en: 'More categories in Email' },
    body: {
      ro: 'AI-ul pune acum și categoriile Ofertă, Contabilitate, Alertă și Candidați. Lead înseamnă doar cineva care vrea să cumpere de la noi; ofertele primite și mesajele care ne vând ceva merg la Ofertă. Emailurile mai vechi se reclasifică pe rând, în fundal. În Inbox ai acum filele Principale, Oferte, Alerte și Zgomot; Principale le ascunde pe celelalte trei.',
      en: 'The AI now also uses the Offer, Accounting, Alert and Jobs categories. Lead means only someone who wants to buy from us; quotes we receive and emails selling us something go to Offer. Older email is reclassified one by one in the background. The Inbox now has the tabs Primary, Offers, Alerts and Noise; Primary hides the other three.',
    },
    features: ['email.view'],
  },
  {
    publishedAt: '2026-12-21T18:25:00+02:00',
    title: { ro: 'Căutarea din Email nu mai pierde litere', en: 'Email search no longer drops letters' },
    body: {
      ro: 'Poți scrie în voie, căutarea pornește când te oprești. Găsește și bucăți de cuvânt, cu sau fără diacritice, în text, la expeditor și în numele atașamentelor. Mai multe cuvinte trebuie să apară toate în conversație, iar rândul arată locul unde s-a găsit. „Resetează filtrele” le șterge acum pe toate.',
      en: 'Type freely, the search starts when you pause. It also finds parts of words, with or without diacritics, in the text, the sender and attachment names. With several words, all of them have to be in the conversation, and the row shows where the match is. “Reset filters” now clears all of them.',
    },
    features: ['email.view'],
  },
  {
    publishedAt: '2026-12-21T18:14:00+02:00',
    title: { ro: 'Rezumatele la emailuri se fac singure', en: 'Email summaries write themselves' },
    body: {
      ro: 'Conversațiile lungi sau cu mai multe mesaje primesc un rezumat de 2-3 propoziții, deasupra mesajelor, fără să mai apeși „Rezumă”. Se reface când vine un mesaj nou, în câteva minute. Emailurile scurte și cele marcate Zgomot nu primesc rezumat; pentru ele rămâne butonul.',
      en: 'Long conversations and those with several messages get a 2-3 sentence summary above the messages, without pressing “Summarize”. It is written again within minutes of a new message. Short emails and those marked Noise get none; the button is still there for them.',
    },
    features: ['email.view'],
  },
  {
    publishedAt: '2026-12-21T17:41:00+02:00',
    title: { ro: 'Emailurile vechi primesc și ele o categorie', en: 'Older emails get a category too' },
    body: {
      ro: 'AI-ul local trece pe rând prin emailurile mai vechi și le pune categoria: Lead, Suport, Factură sau Zgomot. La multe emailuri durează câteva ore. Din „Filtre”, în Email, alegi o singură categorie. Etichetele puse de tine rămân cum sunt.',
      en: 'The local AI goes through older emails one by one and sets their category: Lead, Support, Invoice or Noise. With many emails this takes a few hours. Under “Filters” in Email you can pick a single category. Labels you set stay as they are.',
    },
    features: ['email.view'],
  },
  {
    publishedAt: '2026-12-21T17:40:00+02:00',
    title: { ro: 'Acasă și Setări nu mai sar la încărcare', en: 'Home and Settings no longer jump while loading' },
    body: {
      ro: 'Pe Acasă și în Setări cardurile apar deodată, la locul lor. În istoricul unui client, un apel deschide pagina lui, iar o notiță sau un task deschide tab-ul potrivit. În Email, butonul de reîmprospătare arată clar că lucrează.',
      en: 'On Home and in Settings the cards appear together, in place. In a client’s timeline, a call opens its page, and a note or a task opens the matching tab. In Email, the refresh button clearly shows that it is working.',
    },
    features: [],
  },
  {
    publishedAt: '2026-12-21T17:14:00+02:00',
    title: { ro: 'Necititele se văd pe tab-ul din browser', en: 'Unread count on the browser tab' },
    body: {
      ro: 'Tab-ul arată câte mesaje și emailuri necitite ai, în titlu și pe iconiță, și se actualizează cam o dată pe minut când lucrezi în alt tab. Nu se numără emailurile pe care AI-ul le-a marcat ca zgomot, cele amânate, cele cu o etichetă fără notificări și conversațiile cu notificările oprite. La fel numără acum și bulina de la Email din meniu, iar mai multe emailuri din aceeași conversație se numără o singură dată.',
      en: 'The tab shows how many unread messages and emails you have, in the title and on the icon, and updates about once a minute while you work in another tab. Emails the AI marked as noise, snoozed ones, those under a label with notifications off and muted conversations are not counted. The Email badge in the menu now counts the same way, and several emails in one conversation count once.',
    },
    features: ['email.view', 'mesaje.view'],
  },
  {
    publishedAt: '2026-12-18T14:28:00+02:00',
    title: { ro: 'Lumina orei în toată aplicația', en: 'The light of the hour across the app' },
    body: {
      ro: 'Fundalul și meniul au acum o lumină care își schimbă culorile la răsărit, ziua, la apus și noaptea, ca poza de pe Acasă. Se mișcă încet pe Acasă și în meniu și stă pe loc pe paginile de lucru și pe telefon. Aceleași culori apar pe pagina activă din meniu, pe butonul de asistent și pe cardul unui apel primit. Dacă ai ales altă paletă din Profil, rămân culorile ei. Pe Acasă, lista „Ce am de făcut azi” ocupă toată lățimea. Pe telefon, meniul din Email nu mai intră sub bara de stare, iar butonul de asistent nu mai acoperă „Compune”.',
      en: 'The background and the menu now have a light that changes colour at sunrise, during the day, at sunset and at night, like the photo on Home. It moves slowly on Home and in the menu, and stays still on the work pages and on the phone. The same colours show on the active page in the menu, on the assistant button and on the card of an incoming call. If you picked another palette in Profile, its colours stay. On Home, the list of what you have to do today takes the full width. On the phone, the Email menu no longer slides under the status bar, and the assistant button no longer covers “Compose”.',
    },
    features: [],
  },
  {
    publishedAt: '2026-12-17T16:05:00+02:00',
    title: { ro: 'Alegi modelul și din butonul de asistent', en: 'Pick the model from the assistant button too' },
    body: {
      ro: 'Butonul de asistent din colț are acum lista de modele din Setări, ca pagina Asistent. Pe Mesaje butonul nu mai apare, ca să nu acopere trimiterea. Sub răspuns vezi cu câți tokeni pe secundă scrie modelul.',
      en: 'The assistant button in the corner now has the model list from Settings, like the Assistant page. It no longer shows on Messages, so it does not cover the send button. Under the reply you see how many tokens per second the model writes.',
    },
    features: ['asistent.view'],
  },
  {
    publishedAt: '2026-12-17T08:00:00+02:00',
    title: {
      ro: 'Tema întunecată nouă, apeluri pe tot ecranul, note vocale și un card „Azi”',
      en: 'New dark theme, full-screen calls, voice notes and a “Today” card',
    },
    body: {
      ro: 'Tema întunecată e acum negru-gri, nu bleumarin. Pe telefon, meniul „Mai mult” e opac, navigarea e instantanee, apăsările răspund vizual, lista rămâne unde era când apeși Înapoi, iar aplicația pornește mai repede. Apelurile se deschid pe tot ecranul, cu butoane rotunde jos; „Încheie pentru toți” și partajarea ecranului sunt în „Mai mult”. În Mesaje ai note vocale (ține apăsat pe microfon, glisează stânga ca să anulezi, în sus ca să blochezi, viteză 1×, 1,5× sau 2×), căutare în toate conversațiile, redirecționare, @mențiuni în grupuri și ciorne păstrate pe conversație; mesajele netrimise pleacă singure când revine netul, iar cheile lipsă se cer din nou automat. Acasă are cardul „Azi” (facturi scadente, task-uri, programări, emailuri fără răspuns) și task-urile se bifează de acolo; Ctrl K arată task-urile tale de azi. În Email, glisarea stânga arhivează, dreapta amână până mâine, acțiunile în masă arată progres și rezultat, iar emailurile în masă pleacă simplu, ca unul personal. La Clienți, filtrul, căutarea și pagina rămân la Înapoi și în link. Pagina de rezervare arată ora în fusul vizitatorului, iar pentru site există un widget de rezervare (inline, fereastră sau buton plutitor) cu token din Setări programări. Tot acolo poți închide o zi anume sau îi poți da alt program decât cel săptămânal. În aplicația Android, Setările au cardul „Verifică telefonul”. În Asistent, acțiunile pe email cerute printr-un token (mută, trimite, blochează) așteaptă aprobarea ta, iar diagnosticele noi sunt doar de citit. Fișa clientului are tab-ul „Cronologie” (emailuri, apeluri, notițe, task-uri, facturi și contracte, fiecare doar dacă ai acces), iar dintr-un email legat de un client faci direct un task. Scurtăturile G H, G E, G M, G C și G A te duc pe pagini, iar arhivarea, ștergerea și bifarea se pot anula 5 secunde (sau Ctrl+Z). În setările de email poți alege adresa la care vin răspunsurile la outreach.',
      en: 'The dark theme is now black-gray instead of navy. On the phone, the “More” menu is opaque, navigation is instant, taps respond visually, the list stays where it was when you press Back, and the app starts faster. Calls open full screen, with round buttons at the bottom; “End for everyone” and screen sharing are under “More”. Messages gets voice notes (hold the microphone, slide left to cancel, up to lock, speed 1×, 1.5× or 2×), search across all conversations, forwarding, @mentions in groups and drafts kept per conversation; unsent messages go out on their own when the connection returns, and missing keys are requested again automatically. Home has a “Today” card (invoices due, tasks, bookings, emails without a reply) and tasks can be ticked there; Ctrl K lists your tasks for today. In Email, swiping left archives, swiping right snoozes until tomorrow, bulk actions show progress and result, and bulk emails go out plain, like a personal one. In Clients, the filter, the search and the page stay on Back and in the link. The booking page shows the time in the visitor’s time zone, and there is a booking widget for your site (inline, window or floating button) with a token from Booking settings. There you can also close a specific day or give it hours other than the weekly ones. In the Android app, Settings has a “Check the phone” card. In the Assistant, email actions requested through a token (move, send, block) wait for your approval, and the new diagnostics are read-only. The client sheet has a “Timeline” tab (emails, calls, notes, tasks, invoices and contracts, each only if you have access), and an email linked to a client turns into a task in one step. The shortcuts G H, G E, G M, G C and G A jump between pages, and archiving, deleting and ticking can be undone for 5 seconds (or with Ctrl+Z). Email settings let you choose the address that receives replies to outreach.',
    },
    features: [],
  },
  {
    publishedAt: '2026-11-28T17:00:00+02:00',
    title: {
      ro: 'Notificarea de secvență oprită deschide secvența',
      en: 'The paused sequence notification opens the sequence',
    },
    body: {
      ro: 'Când o secvență se oprește din cauza bounce-urilor, notificarea spune în titlu care secvență, iar dedesubt câte trimiteri au dat bounce și pragul. Click pe ea, din clopoțel sau de pe telefon, deschide direct secvența, unde vezi motivul și o poți reporni. Notificarea vine în limba interfeței tale.',
      en: 'When a sequence pauses because of bounces, the notification names the sequence in its title, with the number of bounced sends and the limit below it. Clicking it, from the bell or on the phone, opens the sequence itself, where you see why it paused and can resume it. The notification comes in your interface language.',
    },
    features: ['email.bulk'],
  },
  {
    publishedAt: '2026-11-28T16:40:00+02:00',
    title: {
      ro: 'Data din contracte e scrisă în limba contractului',
      en: 'Contract dates are written in the contract language',
    },
    body: {
      ro: 'Cu interfața pe engleză, un contract generat din șablon primea data în engleză („November 28, 2026”). Acum data se scrie în limba firmei („28 noiembrie 2026”), oricare ar fi limba interfeței celui care generează contractul.',
      en: 'With the interface in English, a contract generated from a template got its date in English ("November 28, 2026"). The date is now written in the company language ("28 noiembrie 2026"), whatever the interface language of the person generating it.',
    },
    features: ['facturi.contracte'],
  },
  {
    publishedAt: '2026-11-26T11:45:00+02:00',
    title: {
      ro: 'Secvențele arată când sunt terminate sau pe pauză',
      en: 'Sequences show when they are finished or paused',
    },
    body: {
      ro: 'În lista de secvențe, starea era doar Activă sau Pauzată, iar o secvență pusă pe pauză apărea tot Activă. Acum starea e Activă, Pe pauză, Oprită sau Terminată, când nu mai are pe nimeni căruia să-i trimită. Click pe o secvență pe pauză deschide secvența, unde vezi motivul pauzei și o poți relua.',
      en: 'In the sequence list, the state was only Active or Paused, and a paused sequence still showed as Active. The state is now Active, Paused, Stopped or Finished, when it has nobody left to send to. Clicking a paused sequence opens it, where you see why it was paused and can resume it.',
    },
    features: ['email.bulk'],
  },
  {
    publishedAt: '2026-11-25T20:30:00+02:00',
    title: {
      ro: 'Apelurile își păstrează durata și participanții',
      en: 'Calls keep their duration and participants',
    },
    body: {
      ro: 'În lista de apeluri, coloanele Durată și Participanți rămâneau goale. Acum durata se măsoară de la primul om care intră până la ultimul moment în care cineva mai era în apel, iar la participanți apare cel mai mare număr de oameni prezenți deodată. Apelurile încheiate înainte de schimbare rămân fără ele.',
      en: 'In the call list, the Duration and Participants columns stayed empty. The duration now runs from the first person joining to the last moment someone was still in the call, and Participants shows the most people in it at once. Calls that ended before this change stay without them.',
    },
    features: ['apeluri.view'],
  },
  {
    publishedAt: '2026-11-25T19:00:00+02:00',
    title: {
      ro: 'Contractele SaaS se fac din Registru',
      en: 'SaaS contracts are made from the register',
    },
    body: {
      ro: 'Contractul SaaS, anexa de prețuri și actul adițional sunt acum șabloane ale firmei, ca NDA-ul: le editezi în Setări contracte, iar numărul vine din seria șablonului, fără să-l mai scrii de mână în fișa clientului. Pe rândul unui client, „Contract nou” deschide formularul cu clientul ales, iar CUI-ul, sediul și reprezentantul se completează din fișă și le poți corecta. Contractul are două variante, cu lună gratuită și fără.',
      en: 'The SaaS contract, the price annex and the addendum are now company templates, like the NDA: you edit them in Contract settings, and the number comes from the template’s series instead of being typed on the client’s record. On a client row, “New contract” opens the form with the client chosen, and the tax ID, address and representative are filled in from the record, ready to correct. The contract comes in two versions, with a free month and without.',
    },
    features: ['facturi.contracte'],
  },
  {
    publishedAt: '2026-11-25T16:30:00+02:00',
    title: {
      ro: 'Emailurile automate apar la Trimise',
      en: 'Automatic emails show in Sent',
    },
    body: {
      ro: 'Emailurile pe care aplicația le trimite singură oamenilor din afară apar acum în Email → Trimise, la filtrul „Automat”, cu textul trimis și starea livrării: confirmarea și anularea unei programări de pe site, linkul de semnare și copia semnată a unui contract, confirmarea de încasare și reamintirea de plată. Până acum plecau fără să rămână vreo urmă în aplicație.',
      en: 'Emails the app sends on its own to people outside the team now show in Email → Sent, under the “Automatic” filter, with the text sent and the delivery status: a website booking’s confirmation and cancellation, a contract’s signing link and signed copy, the payment confirmation and the payment reminder. Until now they left no trace in the app.',
    },
    features: ['email.view'],
  },
  {
    publishedAt: '2026-11-24T21:20:00+02:00',
    title: {
      ro: 'Semnare prin link',
      en: 'Signing by link',
    },
    body: {
      ro: 'Pe pagina unui contract, „Trimite la semnat” trimite un link pe email omului de pe partea cealaltă. El cere un cod pe email, citește documentul și semnează cu mouse-ul sau cu degetul, de pe telefon. PDF-ul semnat și certificatul de semnare apar în documentele contractului, iar el le poate descărca 30 de zile. Semnătura ta de pe webSIGN rămâne validă: semnezi întâi tu, urci PDF-ul cu „Încarcă versiunea semnată”, apoi trimiți linkul. Cine are semnătură calificată poate urca de pe pagina de semnare PDF-ul semnat de el. Înainte de primul link, adminul generează certificatul de semnare în Setări contracte. Dreptul nou din Module, „Trimitere la semnat prin link”, e oprit implicit.',
      en: 'On a contract page, “Send to sign” emails a link to the person on the other side. They ask for a code by email, read the document and sign with the mouse or a finger, from a phone. The signed PDF and the signing certificate land in the contract’s documents, and they can download them for 30 days. Your webSIGN signature stays valid: you sign first, upload the PDF with “Upload the signed version”, then send the link. Someone with a qualified signature can upload the PDF they signed from the signing page. Before the first link, the admin generates the signing certificate in Contract settings. The new right on the Modules page, “Send contracts to sign by link”, is off by default.',
    },
    features: ['facturi.semnare-contracte'],
  },
  {
    publishedAt: '2026-11-24T18:00:00+02:00',
    title: {
      ro: 'Registrul de contracte',
      en: 'The contracts register',
    },
    body: {
      ro: 'Clienți → Contracte ține acum toate contractele: cele SaaS cu clienții, colaborările, NDA-urile și cele primite de la furnizori. Fiecare are pagina lui, cu termen, responsabil, documente și istoric. „Contract nou” pornește dintr-un șablon al firmei, iar „Încarcă semnat” adaugă un contract venit din afară. Numerele vin dintr-o singură serie, cu lista golurilor libere. La preaviz, calendarul responsabilului primește un eveniment, iar cu 14 zile înainte (sau cât setezi) vine o alertă. Contractele sunt confidențiale: le văd doar adminul și responsabilul.',
      en: 'Clients → Contracts now holds every contract: the SaaS ones with clients, collaborations, NDAs and the ones received from suppliers. Each has its own page with the term, owner, documents and history. “New contract” starts from a company template, and “Upload signed” adds a contract that came from outside. Numbers come from one series, with the list of free gaps. For the notice period, the owner’s calendar gets an event, and an alert arrives 14 days ahead (or as many as you set). Contracts are confidential: only the admin and the owner see them.',
    },
    features: ['facturi.contracte'],
  },
  {
    publishedAt: '2026-11-24T17:50:00+02:00',
    title: {
      ro: 'Șabloane și serii de contracte',
      en: 'Contract templates and series',
    },
    body: {
      ro: 'Un drept nou în pagina Module, „Șabloane și serii de contracte”, oprit implicit. Cu el editezi în Setări contracte șabloanele firmei: câmpurile, cine semnează, seriile de numere și câte zile înainte vine alerta de preaviz. Partea noastră nu primește câmp gol de semnătură, fiindcă semnăm pe webSIGN.',
      en: 'A new right on the Modules page, “Contract templates and series”, off by default. It lets you edit the company templates in Contract settings: the fields, who signs, the number series and how many days ahead the notice alert comes. Our side gets no empty signature field, since we sign on webSIGN.',
    },
    features: ['facturi.sabloane-contracte'],
  },
  {
    publishedAt: '2026-11-19T13:00:00Z',
    title: {
      ro: 'Ceas în apel și „Prelungește”',
      en: 'A clock in calls, and Extend',
    },
    body: {
      ro: 'În apel vezi de cât timp ține. Cu 10 minute înainte să se închidă apare un avertisment, iar gazda sau un admin îl prelungește cu o oră; toți cei din apel văd noua oră. „End for everyone” închide acum apelul și din fereastra mică.',
      en: 'A call shows how long it has run. Ten minutes before it closes a warning shows, and the host or an admin extends it by an hour; everyone in the call sees the new time. “End for everyone” now also closes the call in the small window.',
    },
    features: ['mesaje.view', 'apeluri.view'],
  },
  {
    publishedAt: '2026-11-19T12:50:00Z',
    title: {
      ro: 'Apelul rămâne deschis cât lucrezi și gazda decide cine partajează',
      en: 'The call stays open while you work, and the host decides who shares',
    },
    body: {
      ro: 'Dacă pleci de pe pagina apelului, apelul nu se mai închide: se face o fereastră mică în colț, cu microfon, cameră și ieșire, iar „Mărește” te duce înapoi. Ecranul îl partajează gazda, adică cine a pornit apelul, și adminii. Gazda le dă voie celorlalți, inclusiv invitaților din link, din butonul de pe imaginea fiecăruia sau cu „Oricine poate partaja”.',
      en: 'Leaving the call page no longer ends the call: it becomes a small window in the corner, with microphone, camera and leave, and “Open the call” takes you back. The screen is shared by the host, whoever started the call, and by admins. The host lets others share, link guests included, with the button on each person’s picture or with “Anyone can share”.',
    },
    features: ['mesaje.view', 'apeluri.view'],
  },
  {
    publishedAt: '2026-11-19T12:40:00Z',
    title: {
      ro: 'Mesajele nu mai clipesc „Se decriptează…”',
      en: 'Messages no longer flash “Decrypting…”',
    },
    body: {
      ro: 'Conversațiile se decriptează o dată, în fundal, când deschizi aplicația, și rămân așa: când intri pe o conversație textul e deja acolo. Un mesaj trimis apare direct, fără să clipească. Lista dintr-o fereastră (de exemplu durata linkului la un apel nou) se poate alege din nou. În apel, un click pe o imagine o mărește, iar un ecran partajat se mărește singur; se partajează un singur ecran odată.',
      en: 'Conversations are decrypted once, in the background, when you open the app, and stay that way: when you open a conversation the text is already there. A message you send shows right away, without flashing. Picking from a list inside a dialog (such as the link duration of a new call) works again. In a call, a click on a picture makes it big, and a shared screen gets big on its own; one screen is shared at a time.',
    },
    features: [],
  },
  {
    publishedAt: '2026-11-19T12:30:00Z',
    title: {
      ro: 'Apelurile sună ca la telefon',
      en: 'Calls ring like phone calls',
    },
    body: {
      ro: 'Un apel din Mesaje sună acum pe telefon cu soneria lui și cu vibrație, și pe ecranul blocat, cu „Răspunde” și „Respinge”. Un apel audio pornește în cască și are buton de difuzor, iar cu căști Bluetooth poți lăsa microfonul pe telefon ca să nu se strice sunetul. Pe calculator apare o fereastră de apel mai mare și o notificare cu butoane. După ce iese toată lumea, apelul se închide și butonul „Intră” dispare. Pentru telefon instalează aplicația nouă (1.6) din Setări.',
      en: 'A call from Messages now rings on the phone with its own ringtone and vibration, also on the lock screen, with Answer and Decline. An audio call starts in the earpiece and has a speaker button, and with Bluetooth headphones you can keep the microphone on the phone so the sound stays clear. On a computer a larger call window shows, plus a notification with buttons. Once everyone has left, the call closes and its Join button goes away. On the phone, install the new app (1.6) from Settings.',
    },
    features: ['mesaje.view'],
  },
  {
    publishedAt: '2026-11-18T18:50:00Z',
    title: {
      ro: 'Buton „Vezi” după ce adaugi ceva și liste goale mai clare',
      en: 'A View button after adding something, and clearer empty lists',
    },
    body: {
      ro: 'După ce adaugi un client sau salvezi în Arhivă un fișier primit prin Share, mesajul de confirmare are un buton „Vezi”. Mai multe liste goale arată acum la fel ca restul aplicației. Dacă aveai o sesiune foarte veche, ți se cere o dată parola.',
      en: 'After you add a client or save a shared file to the Archive, the confirmation has a View button. More empty lists now look like the rest of the app. If your session was very old, you will be asked for your password once.',
    },
    features: [],
  },
  {
    publishedAt: '2026-11-18T18:30:00Z',
    title: {
      ro: 'Note vocale mai clare și notificări care dispar singure',
      en: 'Clearer voice notes and notifications that clear themselves',
    },
    body: {
      ro: 'Notele vocale de pe telefon se aud mai clar. Notificarea de pe telefon dispare când citești mesajul sau emailul pe alt dispozitiv; pentru asta instalează aplicația nouă din Setări. Dacă nu ai nicio cutie de email, fereastra de compunere îți spune asta de la început.',
      en: 'Voice notes recorded on a phone sound clearer. A phone notification now disappears when you read the message or email on another device; install the new app from Settings to get this. If you have no mailbox, the compose window tells you right away.',
    },
    features: [],
  },
  {
    publishedAt: '2026-11-18T16:45:00Z',
    title: {
      ro: 'Un singur meniu de perioadă și erori pe înțeles la trimiteri',
      en: 'One period menu and readable send errors',
    },
    body: {
      ro: 'În Financiar, Rapoarte și Trimise alegi perioada din același meniu, care are acum și luna trecută și trimestrul ăsta, iar în Financiar și Rapoarte și un interval ales de tine. Trimiterile și sincronizările picate arată un mesaj clar și un cod, nu textul tehnic al furnizorului. Două firme nu mai pot avea același CIF, chiar dacă e scris diferit.',
      en: 'Financials, Reports and Sent now share one period menu, with last month and this quarter added, plus a custom range on Financials and Reports. Failed sends and syncs show a clear message and a code instead of the provider’s technical text. Two companies can no longer share a tax ID, even when it is written differently.',
    },
    features: [],
  },
  {
    publishedAt: '2026-11-17T17:30:00Z',
    title: {
      ro: 'Mesaje de eroare clare și noutăți în Facturi, Email și Arhivă',
      en: 'Clearer error messages plus fixes across Invoicing, Email and Archive',
    },
    body: {
      ro: 'Mesajele de eroare vin acum traduse și pe înțeles, cu un cod scurt dedesubt când problema ține de server sau de o integrare externă. În plus: motivul respingerii de la ANAF apare pe pagina facturii, proformele arată numărul pe fiecare filtru, în Email vezi și destinatarii din Cc, iar în Arhivă poți selecta toate fișierele din folder, vezi dimensiunile imaginilor în Detalii și ai meniul fișierului direct în previzualizare.',
      en: 'Error messages are now localized and plain-spoken, with a short code underneath when an error comes from the server or an external integration. Also new: ANAF rejection reasons appear on the invoice page, proforma filters show counts, Email threads show Cc recipients, and Archive adds folder-wide selection, image dimensions in Details and the item menu inside the previewer.',
    },
    features: [],
  },
  {
    publishedAt: '2026-11-17T14:00:00Z',
    title: {
      ro: 'Apeluri video și audio criptate cap-la-cap',
      en: 'End-to-end encrypted video and audio calls',
    },
    body: {
      ro: 'Poți porni un apel audio sau video direct dintr-o conversație din Mesaje: colegii primesc notificare și sunet în aplicație și intră cu un click din cardul conversației. Apelurile noi merg prin LiveKit Cloud cu criptare E2EE în browser (cheia nu ajunge la server: circulă prin Mesaje pentru colegi sau în `#k=` pentru invitații din browser fără cont). Poți crea apeluri și direct din meniul fișei de prospect sau atașând automat un link video E2EE la o întâlnire programată. Setările LiveKit stau în Setări → Apeluri.',
      en: 'You can start an audio or video call right from a conversation in Messages: colleagues get a notification and in-app ringtone and join with one click from the conversation card. New calls run on LiveKit Cloud with browser-side E2EE encryption (the key never reaches the server: it travels inside encrypted Messages for colleagues or in `#k=` for guest links with no account). You can also start a call directly from a prospect’s menu or attach an E2EE video link when scheduling a meeting. LiveKit settings live under Settings → Calls.',
    },
    features: ['apeluri.view', 'mesaje.view'],
  },
  {
    publishedAt: '2026-11-17T12:00:00Z',
    title: {
      ro: 'Mesajele sunt criptate de la un capăt la altul',
      en: 'Messages are end-to-end encrypted',
    },
    body: {
      ro: 'Textul și fișierele din Mesaje se criptează pe dispozitivul tău și le citesc doar dispozitivele celor din conversație, nu și serverul. Prima dată faci o cheie de recuperare: păstreaz-o, fără ea și fără alt dispozitiv logat mesajele vechi nu se mai pot citi pe un dispozitiv nou. Un telefon sau un browser nou se aprobă de pe unul deja logat. Căutarea din conversație caută în mesajele deschise pe dispozitivul tău, iar notificarea spune doar „Mesaj nou”. Tot acum: „Info” pe mesajele tale arată cine le-a văzut și când, iar emoji-urile se aleg scriind două puncte și numele lor (:sob) sau din iconița de lângă câmp.',
      en: 'Text and files in Messages are encrypted on your device and read only by the devices of the people in the conversation, not by the server. The first time, you make a recovery key: keep it; without it and without another signed-in device, old messages cannot be read on a new device. A new phone or browser is approved from one where you are already signed in. Search in a conversation looks through the messages opened on your device, and notifications only say “New message”. Also new: “Info” on your messages shows who has seen them and when, and emoji are picked by typing a colon and their name (:sob) or from the icon next to the field.',
    },
    features: ['mesaje.view'],
  },
  {
    publishedAt: '2026-11-17T09:00:00Z',
    title: {
      ro: 'Cutii SMTP dedicate pentru outreach',
      en: 'Dedicated SMTP mailboxes for outreach',
    },
    body: {
      ro: 'În Email → Setările firmei poți adăuga cutii SMTP dedicate pentru outreach, cu plafon zilnic, rampă de încălzire, buton de test și citire automată a bounce-urilor prin IMAP. Trimiterile în masă și secvențele de pe identitatea Outreach rotesc automat între cutiile active și arată cota rămasă pe fiecare.',
      en: 'In Email → Company settings you can add dedicated SMTP mailboxes for outreach, with daily caps, warm-up ramps, a test button, and automatic IMAP bounce detection. Bulk sends and sequences using the Outreach identity rotate across active mailboxes and show the remaining daily quota for each.',
    },
    features: ['email.bulk', 'email.outreach_cutii'],
  },
  {
    publishedAt: '2026-11-16T22:01:00Z',
    title: {
      ro: 'Palete de culori în Profilul meu',
      en: 'Colour palettes in My profile',
    },
    body: {
      ro: 'În Profilul meu poți alege una dintre cele cinci palete de culori (Vanadium, Grafit, Pădure, Chihlimbar, Ardezie), fiecare cu variantă de zi și de noapte. Alegerea se salvează pe contul tău și se aplică pe toate dispozitivele.',
      en: 'In My profile you can pick one of five colour palettes (Vanadium, Graphite, Forest, Amber, Slate), each with day and night modes. Your choice is saved to your account and applies across all devices.',
    },
    features: [],
  },
  {
    publishedAt: '2026-11-16T22:00:00Z',
    title: {
      ro: 'Declarații: recipisa se poate confirma de mână',
      en: 'Declarations: the receipt can be confirmed by hand',
    },
    body: {
      ro: 'Recipisa pentru D301 și D390 depuse pe codul special de TVA nu vine pe email, așa că alerta „fără recipisă” nu se mai închidea. Lângă index e acum butonul „Am recipisa”; alerta se închide singură când depunerea e confirmată și nu mai revine după ce ai văzut-o.',
      en: 'The receipt for D301 and D390 filed on a special VAT code never comes by email, so the “no receipt” alert never cleared. Next to the index there is now an “I have the receipt” button; the alert closes once the filing is confirmed and does not come back after you have seen it.',
    },
    features: ['facturi.declaratii'],
  },
  {
    publishedAt: '2026-11-16T21:59:00Z',
    title: {
      ro: 'Licitații: lista arată doar ce se mai poate depune',
      en: 'Tenders: the list shows only what can still get an offer',
    },
    body: {
      ro: 'Achizițiile directe nu au termen în SICAP și rămâneau în listă la nesfârșit. După 30 de zile (se schimbă sub reguli) trec în „Arată arhivate”, lângă cele închise, cele expirate și cele marcate „Nu mă interesează”. Nu se șterge nimic, arhiva se poate căuta.',
      en: 'Direct acquisitions have no deadline in SICAP and stayed on the list forever. After 30 days (changed under the rules) they move to “Show archived”, with the closed, the expired and those marked “Not interested”. Nothing is deleted; the archive is searchable.',
    },
    features: ['licitatii.view'],
  },
  {
    publishedAt: '2026-11-16T21:58:00Z',
    title: {
      ro: 'Email: etichetele firmei și ale tale, separat',
      en: 'Email: the company’s labels and yours, apart',
    },
    body: {
      ro: 'Pe un mesaj se poate pune doar o etichetă a firmei sau una a ta, niciodată a unui coleg. Setările firmei spun că etichetele de acolo le văd toți; pe cele doar ale tale le faci în Setările mele.',
      en: 'A message can carry only a company label or one of your own, never a colleague’s. Company settings say their labels are seen by everyone; labels only you see are made in My settings.',
    },
    features: ['email.view'],
  },
  {
    publishedAt: '2026-11-16T21:57:00Z',
    title: {
      ro: 'Notificări închise peste tot, cifre care încap, grafice mai curate',
      en: 'Notifications closed everywhere, figures that fit, cleaner charts',
    },
    body: {
      ro: 'O conversație sau un email citit pe un dispozitiv își închide notificarea în celelalte browsere. Cifrele mari din carduri se micșorează în loc să iasă din card. Pe Acasă, „Venitul pe zile” nu mai taie zilele de jos. Rândul ales dintr-un tabel are conturul întreg. La hover pe grafice nu mai apare blocul alb, iar „Evoluție clienți activi/demo” e o arie cu ultima valoare scrisă la capăt.',
      en: 'A conversation or email read on one device closes its notification in your other browsers. Large figures in cards shrink instead of spilling out. On Home, “Revenue by day” no longer cuts the day labels. The focused table row has its full frame. Hovering a chart no longer shows a white block, and “Active/demo clients over time” is an area with the last value written at its end.',
    },
    features: [],
  },
  {
    publishedAt: '2026-11-16T19:00:00Z',
    title: {
      ro: 'Scorul prospecților: mărimea ideală a firmei se alege din Setări',
      en: 'Prospect score: the ideal company size is set in Settings',
    },
    body: {
      ro: 'În Setări, la scor, alegi câți angajați au firmele cărora le vinzi cel mai ușor (implicit 4–20). Când treci pe altă nișă, de pildă firme de 50–200 de oameni, scorul le dă lor punctajul maxim la mărime.',
      en: 'In the score settings you pick how many employees the companies you sell to most easily have (4–20 by default). When you move to another niche, say companies of 50–200 people, the score gives them full marks for size.',
    },
    features: ['clienti.prospectare'],
  },
  {
    publishedAt: '2026-11-16T17:00:00Z',
    title: {
      ro: 'Prospecți: ce s-a aflat despre firmă intră în scor',
      en: 'Prospects: what research found counts in the score',
    },
    body: {
      ro: 'Fișa firmei are o secțiune nouă, „Cercetare”: amenzi în ultimele 6 luni, prezență în știri, știri negative, semne de creștere și dacă folosește deja o soluție similară, fiecare cu „Nu știu” până verifică cineva. Se completează de mână sau la import. În Setări, un criteriu pe ele poate și scădea scorul (de pildă pentru amenzi).',
      en: 'The company sheet has a new “Research” section: fines in the last 6 months, news presence, negative news, growth signs and whether it already uses a similar product, each “Unknown” until someone checks. Fill it in by hand or through import. In Settings, a criterion on them can also lower the score (for fines, say).',
    },
    features: ['clienti.prospectare'],
  },
  {
    publishedAt: '2026-11-16T15:30:00Z',
    title: {
      ro: 'Prospecți: scorul arată potrivirea, filtrul Contact arată pe cine poți suna',
      en: 'Prospects: the score shows fit, the Contact filter shows whom you can call',
    },
    body: {
      ro: 'Scorul nu mai scade când lipsește telefonul: o firmă potrivită fără date de contact e de completat, nu mai slabă. Cu filtrul nou „Contact” vezi separat firmele de sunat acum și pe cele de completat. Cifra de afaceri contează pe o scară care chiar deosebește firmele din listă.',
      en: 'The score no longer drops when the phone is missing: a good fit without contact details is one to research, not a weaker one. The new “Contact” filter splits the companies to call now from those to research. Turnover counts on a scale that actually tells the companies on the list apart.',
    },
    features: ['clienti.prospectare'],
  },
  {
    publishedAt: '2026-11-16T14:00:00Z',
    title: {
      ro: 'Scorul prospecților: criteriile adaugă puncte',
      en: 'Prospect score: criteria add points',
    },
    body: {
      ro: 'Un criteriu din Setări adaugă acum punctele lui la scorul firmelor care îl bifează, iar celelalte rămân cum erau; înainte, un criteriu nou cobora scorul tuturor celor care nu-l bifau. Firmele cu bilanț depus, dar fără cifră de afaceri și fără angajați rămân SKIP, iar o firmă profitabilă cu capital propriu puțin negativ nu mai e oprită la WARM.',
      en: 'A criterion in Settings now adds its points to the companies that match it and leaves the rest as they were; before, a new criterion lowered everyone who did not match it. Companies with a filed balance sheet but no turnover and no employees stay SKIP, and a profitable company with slightly negative equity is no longer held at WARM.',
    },
    features: ['clienti.prospectare'],
  },
  {
    publishedAt: '2026-11-16T12:00:00Z',
    title: {
      ro: 'Prospecți: scorul nu mai pedepsește datele lipsă',
      en: 'Prospects: the score no longer punishes missing data',
    },
    body: {
      ro: 'Un câmp necunoscut nu mai trage scorul în jos ca și cum ar fi zero, iar firmele fără bilanț nu mai ajung automat la SKIP: rămân cel mult NURTURE, până le completezi datele. O firmă cu capital propriu negativ sau cu prea puține date nu mai poate fi HOT, nici cu criterii. Scorul ține cont acum și de creșterea cifrei de afaceri și de cât de recent e bilanțul.',
      en: 'An unknown field no longer drags the score down as if it were zero, and companies without a balance sheet no longer drop to SKIP: they stay NURTURE at most until you fill in their data. A company with negative equity or too little data can no longer be HOT, not even through criteria. The score now also weighs turnover growth and how recent the balance sheet is.',
    },
    features: ['clienti.prospectare'],
  },
  {
    publishedAt: '2026-11-16T10:00:00Z',
    title: {
      ro: 'Mesaje și Arhivă: două reparații mici',
      en: 'Messages and Archive: two small fixes',
    },
    body: {
      ro: 'În Mesaje, ziua lipită sus apare doar cât derulezi, așa că nu mai acoperă primul mesaj. În Arhivă, coloana Modificat arată și la foldere data ultimei schimbări dinăuntru.',
      en: 'In Messages, the day pinned at the top shows only while you scroll, so it no longer covers the first message. In the Archive, the Modified column also shows the last change inside a folder.',
    },
    features: ['mesaje.view', 'arhiva.view'],
  },
  {
    publishedAt: '2026-11-16T09:40:00Z',
    title: {
      ro: 'Rapoartele, la un click din Financiar',
      en: 'Reports one click away from Financials',
    },
    body: {
      ro: 'Jos pe pagina Financiar e acum un dosar cu rapoartele: MRR și clienți, două perioade, cheltuieli pe categorii și raportul lunar. Fiecare card arată forma raportului și te duce direct la el. Înregistrările fără categorie apar peste tot ca „Necategorizat”.',
      en: 'The bottom of the Financials page now has a folder with the reports: MRR and clients, two periods, expenses by category and the monthly report. Each card shows the shape of its report and takes you straight to it. Records without a category show as “Uncategorized” everywhere.',
    },
    features: ['financiar.rapoarte'],
  },
  {
    publishedAt: '2026-11-16T09:10:00Z',
    title: {
      ro: 'Același aspect pe toate paginile',
      en: 'The same look on every page',
    },
    body: {
      ro: 'Clienți, Facturi, Email, Reconciliere, Calendar, Mesaje, Notițe, Arhivă, Echipă și restul paginilor au acum aceleași butoane, aceleași pastile de stare și un singur buton „Filtre”. În Clienți și Facturi rândul începe cu firma. În Calendar, „Partajează” și „Programări” sunt în meniul ⋯ de lângă „Eveniment nou”. Mărimile fișierelor și procentele se scriu cu virgulă, iar Istoricul arată fiecare acțiune în cuvinte.',
      en: 'Clients, Invoices, Email, Reconciliation, Calendar, Messages, Notes, Archive, Team and the other pages now share the same buttons, the same state pills and a single “Filters” button. In Clients and Invoices a row starts with the company. In the Calendar, “Share” and “Bookings” sit in the ⋯ menu next to “New event”. File sizes and percentages use the decimal separator of your language, and History names every action in words.',
    },
    features: [],
  },
  {
    publishedAt: '2026-11-16T09:00:00Z',
    title: {
      ro: 'Aspect nou, Acasă și Financiar refăcute',
      en: 'New look, Home and Financials rebuilt',
    },
    body: {
      ro: 'Aplicația are alt aspect: piatră albă ziua, albastru adânc noaptea, font nou și butoane mai aerisite. Acasă are o fereastră cu fotografie după ora firmei, cifrele lunii cu diferența față de luna trecută și un buton cu ce cere atenția. Cu Editează îți aranjezi singur widget-urile, iar „Revino la așezarea firmei” le readuce pe cele ale echipei. Pagina Financiar arată venitul, cheltuielile sau profitul cu schimbarea față de perioada anterioară; un click pe un client sau o categorie filtrează toată pagina. La o plată primită apare un mesaj, iar din Profilul meu poți porni și un sunet.',
      en: 'The app has a new look: white stone by day, deep blue by night, a new font and roomier buttons. Home has a window with a photo that follows the company clock, the month’s figures with the change from last month, and a button for what needs attention. Edit lets you arrange your own widgets, and “Back to the company layout” restores the team’s. The Financials page shows revenue, expenses or profit with the change from the previous period; a click on a client or a category filters the whole page. A payment received shows a message, and you can turn on a sound from My profile.',
    },
    features: [],
  },
  {
    publishedAt: '2026-11-15T18:50:00Z',
    title: {
      ro: 'Rămâi logat: fără login în fiecare săptămână',
      en: 'Stay logged in: no weekly login',
    },
    body: {
      ro: 'Rămâi logat cât timp deschizi aplicația măcar o dată la 60 de zile, și pe telefon. Dacă cineva îți copiază sesiunea, toate dispozitivele acelui login sunt delogate. În Profilul meu, la Dispozitive, vezi unde ești logat și poți deloga un dispozitiv. Când creezi un token API sau schimbi rolul unui coleg, ți se cere din nou parola dacă n-ai scris-o în ultimele 10 minute.',
      en: 'You stay logged in as long as you open the app at least once every 60 days, on your phone too. If someone copies your session, all devices of that login are logged out. In My profile, under Devices, you see where you are logged in and can log a device out. When you create an API token or change a colleague’s role, you are asked for your password again if you have not typed it in the last 10 minutes.',
    },
    features: [],
  },
  {
    publishedAt: '2026-11-15T18:49:00Z',
    title: {
      ro: 'Token-uri API: aplicația din terminal și din Claude Code',
      en: 'API tokens: the app from a terminal and from Claude Code',
    },
    body: {
      ro: 'În Profilul meu, la Token-uri API, îți faci un token personal cu care scripturile și Claude Code folosesc aplicația în numele tău. Are cel mult drepturile rolului tău și implicit doar citire (bifezi explicit ce trebuie să scrie), expiră în 30, 90 sau 365 de zile ori deloc, iar valoarea o vezi o singură dată, la creare. Îl revoci oricând și încetează imediat; schimbarea sau resetarea parolei îl revocă și ea. Adminul vede în Echipă token-urile active ale firmei și le poate revoca. În Istoric, ce s-a făcut cu un token apare ca „nume, prin token X”. Funcția e oprită până o pornește adminul pentru rolul tău.',
      en: 'In My profile, under API tokens, you make a personal token that scripts and Claude Code use to work in the app on your behalf. It has at most your role’s rights and is read-only by default (you tick what it has to write), expires in 30, 90 or 365 days or never, and you see the value only once, when you create it. You can revoke it any time and it stops at once; changing or resetting your password revokes it too. The admin sees the company’s active tokens in Team and can revoke them. In History, what was done with a token shows as “name, via token X”. The feature is off until the admin turns it on for your role.',
    },
    features: ['echipa.tokenuri', 'echipa.administrare'],
  },
  {
    publishedAt: '2026-11-15T16:00:00Z',
    title: {
      ro: 'Facturi: tab-ul Luna (închidere de lună), reguli email furnizori și import PDF din Email',
      en: 'Invoices: Month tab (monthly close), supplier email rules and PDF import from Email',
    },
    body: {
      ro: 'Tab-ul nou Luna din Facturi adună la un loc toate facturile emise, primite prin e-Factura, email sau manual, plus cheltuielile recurente și furnizorii așteptați care încă nu au factură. Poți arhiva documentele lipsă cu un click, confirma datele extrase din PDF, descărca pachetul complet al lunii (.zip cu Emise, Primite, Declarații și sumar CSV) și marca luna ca închisă. În Setări → Facturi configurezi reguli de recunoaștere automată a facturilor PDF primite pe email (cu preseturi Anthropic și Hetzner și scanare pe ultimele 3 luni), iar din Email poți importa orice atașament PDF direct ca factură primită.',
      en: 'The new Month tab in Invoices brings together all issued, e-Factura, email, and manual invoices, plus expected recurring expenses and supplier rules still missing a PDF. You can archive missing documents in one click, confirm extracted PDF details, download the full monthly package (.zip with Issued, Received, Declarations and CSV summary), and mark the month as closed. In Settings → Invoices you can configure automatic supplier email rules (with Anthropic and Hetzner presets and a 3-month backfill), and from Email you can import any PDF attachment directly as a received invoice.',
    },
    features: ['facturi.view', 'facturi.emitere', 'facturi.setari'],
  },
  {
    publishedAt: '2026-11-13T16:45:00+02:00',
    title: {
      ro: 'Facturi: pagină pentru fiecare factură, plăți parțiale, editor cu previzualizare, storno și proformă',
      en: 'Invoices: a page for every invoice, partial payments, an editor with preview, storno and proforma',
    },
    body: {
      ro: 'Lista Emise are tab-uri cu număr (Toate, Ciorne, De încasat, Restante, Încasate, Respinse ANAF), suma pe primul loc și o bandă de totaluri care urmează filtrele. Factura are pagina ei, cu cronologie, plăți și acțiunile potrivite stării. Încasarea se înregistrează cu sumă, dată și metodă, poate fi parțială, iar înainte de salvare vezi ce stare și ce rest rezultă; din Reconciliere se creează plăți, iar ciornele nu mai pot fi marcate plătite. Editorul e o pagină cu documentul real alături, ciorna se salvează singură, clientul nou se adaugă din CIF, iar „Emite” cere o ultimă confirmare cu numărul, clientul și totalul. Stornezi o factură integral sau parțial, în aceeași serie, iar proforma are seria ei (PRO), nu merge la ANAF și nu intră în nicio sumă sau declarație. Din ea faci factura cu liniile deja copiate.',
      en: 'The Issued list has tabs with counts (All, Drafts, To collect, Overdue, Paid, ANAF rejected), the amount first and a totals band that follows the filters. Every invoice has its own page, with a timeline, payments and the actions that fit its state. A payment is recorded with an amount, a date and a method, can be partial, and before you save you see the state and the balance it leaves; Reconciliation now creates payments, and drafts can no longer be marked paid. The editor is a page with the real document next to it, the draft saves itself, a new client is added from the tax ID, and “Issue” asks for a last confirmation naming the number, the client and the total. You reverse an invoice in full or in part, in the same series, and a proforma has its own series (PRO), does not go to ANAF and counts in no total or declaration. It turns into an invoice with the lines already copied.',
    },
    features: ['facturi.view'],
  },
  {
    publishedAt: '2026-11-10T23:00:00+02:00',
    title: {
      ro: 'Setări: analitica de utilizare cu PostHog',
      en: 'Settings: usage analytics with PostHog',
    },
    body: {
      ro: 'Pui cheia proiectului PostHog în Setări și aplicația începe să trimită click-urile fără efect, click-urile repetate, erorile și înregistrări ale sesiunilor, cu tot textul și toate câmpurile mascate. Evenimentele poartă numele și rolul omului și numele firmei. Fără cheie nu se încarcă nimic.',
      en: 'Put the PostHog project key in Settings and the app starts sending dead clicks, rage clicks, errors and session recordings, with every text and every field masked. Events carry the person’s name and role and the company name. Without a key nothing loads.',
    },
    features: ['setari.analitica'],
  },
  {
    publishedAt: '2026-11-10T22:00:00+02:00',
    title: {
      ro: 'Clienți: fiecare prospect are un responsabil, iar lucrul pe ei e mai rapid',
      en: 'Clients: every prospect has an owner, and working them is faster',
    },
    body: {
      ro: 'Un prospect liber îl iei cu „Îl iau eu”; fără activitate, se eliberează singur. Transferi, ceri transfer sau acces, adaugi colaboratori. Fișa are oameni de contact, notițe cu @mențiuni, task-uri și pasul următor. Salvezi vederi filtrate, treci între listă, board și prognoză, aduni prospecți în liste și suni din sesiunea de apeluri. Importul și exportul merg din Excel, iar dublurile se unesc din Sănătate. Secvențele de email primesc pași de apel, task și LinkedIn, variante A/B și pauză la bounce. Pe fișă, „Meet” programează o întâlnire și trimite invitația cu fișier de calendar, iar în Notițe înregistrezi sau încarci note vocale.',
      en: 'You take a free prospect with “I’ll take it”; with no activity, it is released on its own. Transfer, ask for a transfer or access, add collaborators. The sheet has contact people, notes with @mentions, tasks and the next step. Save filtered views, switch between list, board and forecast, gather prospects in lists and call from the call session. Import and export run from Excel, and duplicates are merged from Health. Email sequences get call, task and LinkedIn steps, A/B variants and a pause on bounces. On the sheet, “Meet” schedules a meeting and sends the invitation with a calendar file, and in Notes you record or upload voice notes.',
    },
    features: ['clienti.view', 'email.bulk'],
  },
  {
    publishedAt: '2026-11-09T21:00:00+02:00',
    title: {
      ro: 'Pe telefon, meniul „Mai mult” se derulează până jos',
      en: 'On the phone, the “More” menu scrolls all the way down',
    },
    body: {
      ro: 'Meniul deschis din „Mai mult” nu se derula când țineai degetul pe listă, așa că paginile de la final, ca Setările, nu se vedeau. Acum se derulează de oriunde.',
      en: 'The menu opened from “More” did not scroll with a finger on the list, so the pages at the end, such as Settings, were out of reach. It now scrolls from anywhere.',
    },
    features: [],
  },
  {
    publishedAt: '2026-11-09T20:02:00+02:00',
    title: {
      ro: 'Echipă: ștergi un om invitat sau dezactivat, vezi invitațiile expirate',
      en: 'Team: delete an invited or disabled person, see expired invitations',
    },
    body: {
      ro: 'Din meniul unui om invitat sau dezactivat ai acum Șterge: dispare din echipă, iar adresa lui poate fi invitată din nou. Un om activ se dezactivează întâi. Cine n-a intrat la timp apare cu „Invitație expirată” și primește alt link din „Retrimite invitația”.',
      en: 'The menu of an invited or disabled person now has Delete: they leave the team and their address can be invited again. An active person is disabled first. Someone who did not sign in in time shows as “Invitation expired” and gets a new link from “Resend invitation”.',
    },
    features: ['echipa.administrare'],
  },
  {
    publishedAt: '2026-11-09T20:01:00+02:00',
    title: {
      ro: 'Email: fiecare vede doar mesajele de pe cutiile lui, chiar dacă subiectul e același',
      en: 'Email: everyone sees only the messages on their own mailboxes, even with the same subject',
    },
    body: {
      ro: 'Două emailuri de la același expeditor, cu același subiect, trimise pe cutiile a doi colegi, ajungeau în același fir și fiecare îl vedea și pe al celuilalt. Acum sunt fire separate, iar un fir deschis arată doar mesajele de pe cutiile tale.',
      en: 'Two emails from the same sender with the same subject, sent to two colleagues\' mailboxes, ended up in one thread and each saw the other\'s. They are now separate threads, and an open thread shows only the messages on your mailboxes.',
    },
    features: ['email.view'],
  },
  {
    publishedAt: '2026-11-09T20:00:00+02:00',
    title: {
      ro: 'Aplicația Android se actualizează din Setări',
      en: 'The Android app updates from Settings',
    },
    body: {
      ro: 'În aplicație, Setări are acum cardul Aplicație Android cu versiunea instalată și butonul „Actualizează aplicația”, care descarcă versiunea nouă în browser. Nu mai trebuie să deschizi site-ul separat.',
      en: 'In the app, Settings now has the Android app card with the installed version and an “Update the app” button that downloads the new version in the browser. No need to open the site separately anymore.',
    },
    features: ['setari.view'],
  },
  {
    publishedAt: '2026-11-09T18:00:00+02:00',
    title: {
      ro: 'Calendar: vederi Zi și Program, tragi ca să muți sau să creezi, o ocurență a unei serii se mută sau se anulează singură',
      en: 'Calendar: Day and Schedule views, drag to move or create, one occurrence of a series can be moved or canceled on its own',
    },
    body: {
      ro: 'Calendarul are acum vederile Zi, Săptămână, Lună și Program. Tragi un eveniment ca să-l muți, tragi de marginea de jos ca să-i schimbi durata și tragi un interval gol ca să creezi unul; pe telefon ții apăsat. La un eveniment care se repetă alegi dacă schimbi doar acea zi, aceasta și următoarele sau toată seria. După orice schimbare apare „Anulează”, iar cât e mesajul pe ecran merge și Ctrl+Z. Poți pune până la 5 notificări și repetări lunare („a patra joi”) sau anuale, iar sub formular vezi regula scrisă în cuvinte. Evenimentul se deschide întâi la citit, cu Editează, Duplică și Șterge; ai și căutare în calendar (tasta /) și scurtături (c, t, n, p, d, w, m, a). Calendarele colegilor se aleg dintr-un singur buton, „Calendare”, iar programările de pe site au butoanele „Intră în apel” și „Copiază linkul”. Întâlnirile care se repetă create înainte de 25 octombrie apar din nou la ora la care le-ai creat (se mutaseră cu o oră). Plățile recurente apar în calendar doar la cei care văd cheltuielile. Fiecare om are culoarea lui, aceeași ca în Mesaje, iar un eveniment o ia implicit; din formular poți alege una din 8 culori.',
      en: 'The calendar now has Day, Week, Month and Schedule views. Drag an event to move it, drag its bottom edge to change the length, and draw over an empty range to create one; on a phone, press and hold. For a repeating event you choose whether to change just that day, this and the following ones, or the whole series. After any change “Undo” appears, and Ctrl+Z works while the message is on screen. You can add up to 5 notifications and monthly (“fourth Thursday”) or yearly repeats, and under the form you see the rule written out. An event opens for reading first, with Edit, Duplicate and Delete; there is also calendar search (the / key) and shortcuts (c, t, n, p, d, w, m, a). Colleagues\' calendars are picked from a single “Calendars” button, and bookings from the site have “Join call” and “Copy link”. Recurring meetings created before 25 October show again at the hour they were created (they had drifted an hour). Recurring payments appear in the calendar only for people who see expenses. Each person has their own colour, the same as in Messages, and events take it by default; the form offers 8 colours to pick from.',
    },
    features: ['calendar.view'],
  },
  {
    publishedAt: '2026-11-09T12:00:00+02:00',
    title: {
      ro: 'Notițe: editor cu formatare, liste de bifat, culori, versiuni; în Plan tragi obiectivele între niveluri',
      en: 'Notes: editor with formatting, checklists, colors, versions; in Plan you drag goals between tiers',
    },
    body: {
      ro: 'Notița se scrie într-un editor cu titluri, liste, liste de bifat, citate și cod. Apeși / ca să alegi un bloc, selectezi text ca să-l faci aldin sau link, iar salvarea se face singură, fără buton. Notițele vechi se deschid ca până acum și nu pierd nimic. Fiecare notiță poate avea o culoare și etichete, se poate fixa, arhiva sau muta în Coș, unde stă 30 de zile și o poți restaura. După orice acțiune apare „Anulează”. Din ⋯ vezi versiunile mai vechi ale notiței și o aduci înapoi pe cea dorită. Notițele apar și în căutarea Ctrl K, doar ale tale. Bifezi mai multe notițe odată ca să le arhivezi, să le colorezi sau să le pui o etichetă. În Plan tragi un obiectiv dintr-un nivel în altul, iar Enter în titlul unui obiectiv deschis adaugă unul nou sub el. În Wishlist, Personal / Firmă și Necesități / Plăceri sunt acum în butonul Filtru.',
      en: 'A note is written in an editor with headings, lists, checklists, quotes and code. Press / to pick a block, select text to make it bold or a link, and saving happens on its own, with no button. Old notes open as before and lose nothing. Each note can have a color and labels, and can be pinned, archived or moved to the Trash, where it stays for 30 days and can be restored. “Undo” appears after any action. From ⋯ you see the older versions of a note and bring back the one you want. Notes also show up in Ctrl K search, yours only. Tick several notes at once to archive them, color them or add a label. In Plan you drag a goal from one tier to another, and Enter in the title of an open goal adds a new one under it. In Wishlist, Personal / Company and Needs / Wants are now under the Filter button.',
    },
    features: ['notite.view'],
  },
  {
    publishedAt: '2026-11-09T11:30:00+02:00',
    title: {
      ro: 'Arhivă: Coș cu restaurare, anulare, previzualizare cu săgeți, selecție multiplă și tragere',
      en: 'Archive: Trash with restore, undo, preview with arrows, multi-select and drag',
    },
    body: {
      ro: 'Ștergerea nu mai cere confirmare: elementul trece în Coș, unde stă 30 de zile și îl restaurezi, iar un folder se șterge cu tot ce are în el. Fișierele șterse înainte de această actualizare apar acum în Coș pentru 30 de zile, apoi dispar definitiv. După ștergere, mutare sau redenumire apare „Anulează”. Un fișier se deschide peste pagină, cu ← → între fișierele folderului, iar „Detalii” arată locul lui, cine l-a creat și cine are acces. Bifezi mai multe elemente (Ctrl sau Shift + click, pe telefon apăsare lungă) și le muți, le ștergi sau le descarci, ori le tragi peste un folder. Fișierele încărcate apar într-un panou cu progres pe fiecare, iar unul eșuat se reîncearcă. Lista arată acum toate fișierele folderului, pe pagini, nu doar primele 50. Folderele pot avea culoare, ai „Recente” și „Cu stea”, iar căutarea găsește și foldere, fără să conteze diacriticele.',
      en: 'Deleting no longer asks for confirmation: the item goes to the Trash, where it stays for 30 days and can be restored, and a folder is deleted with everything in it. Files deleted before this update now appear in the Trash for 30 days, then disappear for good. After a delete, move or rename, “Undo” appears. A file opens over the page, with ← → between the files of the folder, and “Details” shows where it is, who created it and who has access. Tick several items (Ctrl or Shift + click, long press on a phone) to move, delete or download them, or drag them onto a folder. Uploaded files appear in a panel with progress on each, and a failed one can be retried. The list now shows every file in the folder, in pages, not only the first 50. Folders can have a color, there are “Recent” and “Starred”, and search finds folders too, whatever the diacritics.',
    },
    features: ['arhiva.view'],
  },
  {
    publishedAt: '2026-11-06T12:30:00+02:00',
    title: {
      ro: 'Email: „Trimise” arată și cutiile comune, cu filtrul „Trimis de”',
      en: 'Email: “Sent” covers shared mailboxes, with a “Sent by” filter',
    },
    body: {
      ro: 'În „Trimise” vezi tot ce a plecat de pe cutiile tale, nu doar ce ai trimis tu: pe o cutie comună, ca outreach, apar și emailurile colegilor și ale secvențelor. Sub adresă scrie cine a trimis, iar filtrul „Trimis de” te lasă să vezi doar ce ai trimis tu, ce a trimis un coleg sau ce a plecat automat.',
      en: 'In “Sent” you see everything that left your mailboxes, not only what you sent: on a shared mailbox such as outreach, colleagues’ and sequences’ emails show up too. Under the address it says who sent it, and the “Sent by” filter shows only what you sent, what a colleague sent, or what went out automatically.',
    },
    features: ['email.trimitere'],
  },
  {
    publishedAt: '2026-11-06T11:30:00+02:00',
    title: {
      ro: 'Email: „Trimise” se deschide pentru toți cei care trimit',
      en: 'Email: “Sent” opens for everyone who sends',
    },
    body: {
      ro: 'Folderul „Trimise” dădea eroare la încărcarea istoricului pentru cine nu avea Trimitere Bulk. Acum îți arată emailurile trimise de tine, cu starea lor; campaniile și trimiterile colegilor rămân la cei cu Trimitere Bulk.',
      en: 'The “Sent” folder failed to load its history for anyone without Bulk send. It now shows the emails you sent, with their state; campaigns and colleagues’ sends stay with whoever has Bulk send.',
    },
    features: ['email.trimitere'],
  },
  {
    publishedAt: '2026-11-04T17:30:00+02:00',
    title: {
      ro: 'Secvențe: înscrierile în ordine, pașii numărați corect',
      en: 'Sequences: enrollments in order, steps counted right',
    },
    body: {
      ro: 'Lista de înscrieri începe cu cei neîncepuți, apoi activii, completații și opriții, iar în fiecare grup pasul crește de sus în jos. Bara unui pas arată câți l-au primit, nu doar câți au rămas la el, deci Pas 1 nu mai scade când oamenii trec la Pas 2. O adresă cu bounce, spam sau dezabonare trece pe Oprit la următoarea rulare a secvenței, nu abia când i-ar fi venit rândul; oricum nu primea nimic.',
      en: 'The enrollments list starts with those not started, then active, completed and stopped, and inside each group the step goes up from top to bottom. A step’s bar shows how many received it, not only how many are still on it, so Step 1 no longer drops when people move on to Step 2. An address that bounced, complained or unsubscribed moves to Stopped on the sequence’s next run instead of when its turn would have come; it was not getting anything either way.',
    },
    features: ['email.view'],
  },
  {
    publishedAt: '2026-11-04T15:00:00+02:00',
    title: {
      ro: 'Mesaje: la zi pe toate device-urile, inițiale cu bulină, membri în grupuri',
      en: 'Messages: current on every device, initials with a dot, group members',
    },
    body: {
      ro: 'Ce scrii de pe telefon apare pe dash fără reîncărcare, și invers, chiar dacă tab-ul a stat în fundal. Când citești sau răspunzi pe dash, notificarea conversației dispare de pe telefon la următoarea deschidere a aplicației, la fel când mesajul necitit e șters. O conversație lungă se deschide la capăt, iar ziua de sus nu se mai adună una sub alta: Ieri lasă locul lui Azi. Fiecare om are inițialele în culoarea lui, cu bulină verde când e în aplicație; în grupuri le vezi lângă primul mesaj din serie. Acțiunile unui mesaj stau sub săgeata din colțul lui, ca în WhatsApp, nu într-o bară peste conversație. Cine a făcut grupul adaugă și scoate oameni din panoul conversației.',
      en: 'What you write on the phone shows on the dash without a reload, and the other way round, even after the tab sat in the background. When you read or reply on the dash, the conversation’s notification leaves the phone the next time you open the app, and so it does when the unread message is deleted. A long conversation opens at its end, and the day at the top no longer piles up: Yesterday makes room for Today. Everyone has their initials in their own colour, with a green dot while they are in the app; in groups you see them beside the first message of a series. A message’s actions sit under the arrow in its corner, as in WhatsApp, not in a bar over the conversation. Whoever made a group adds and removes people from the conversation panel.',
    },
    features: ['mesaje.view'],
  },
  {
    publishedAt: '2026-11-04T12:30:00Z',
    title: {
      ro: 'Clienți: notițele se văd la orice zoom, arhiva e a fiecăruia',
      en: 'Clients: notes show at any zoom, the archive is your own',
    },
    body: {
      ro: 'Coloana Notițe din Prospectare nu mai dispare când ecranul e mai îngust sau zoom-ul mai mare: pe un tabel îngust, notița și statusul trec sub numele firmei. Scorul stă sub prioritate, responsabilul sub status, iar angajații și cifra de afaceri într-o singură coloană, ca să încapă mai mult pe rând. Arhivarea e acum a fiecăruia: un prospect pe care îl arhivezi dispare doar din lista ta, colegii îl văd în continuare.',
      en: 'The Notes column in Prospects no longer disappears on a narrower screen or a larger zoom: on a narrow table, the note and the status move under the company name. The score sits under the priority, the owner under the status, and employees and turnover share one column, so more fits on a row. Archiving is now personal: a prospect you archive disappears only from your list, your colleagues still see it.',
    },
    features: ['clienti.prospectare'],
  },
  {
    publishedAt: '2026-11-04T09:40:00Z',
    title: {
      ro: 'Email: trimitere anulabilă, ciorne automate și setările mele',
      en: 'Email: undoable send, automatic drafts and my settings',
    },
    body: {
      ro: 'Fiecare mesaj stă acum pe o singură linie, cu un fragment din text, iar acțiunile apar la hover. După „Trimite” ai 5 secunde să dai „Anulează”, iar mesajul se întoarce în ciornă. Ferestrele de compunere salvează ciorna singure, se pot minimiza, iar răspunsul se scrie în pagina firului; Ctrl+Enter trimite. În fir, cel mai nou mesaj e sus și cele vechi sunt restrânse, iar ‹ › te mută între emailuri. Căutarea are filtre (De la, Necitit, perioadă) și sugestii, iar „Descarcă tot” aduce atașamentele unui mesaj într-un zip. Un email HTML lat se micșorează să încapă pe ecranul telefonului. În „Setările mele” ai semnătura ta pe fiecare cutie, un plafon propriu de outreach, mai mic decât al firmei, și etichetele și regulile tale. Un mesaj către o adresă dezabonată e refuzat acum pe orice cale de trimitere, iar chip-ul adresei se face roșu încă de când o scrii. La Trimise, cifrele de sus sunt și filtre (click pe Deschideri arată doar emailurile deschise), iar sursa, reacția, starea și perioada stau într-un singur buton Filtre.',
      en: 'Each message is now a single line with a preview of the text, and the actions show on hover. After “Send” you have 5 seconds to press “Undo”, and the message goes back to a draft. Compose windows save the draft by themselves and can be minimized, and a reply is written on the thread page; Ctrl+Enter sends. In a thread, the newest message is on top and older ones are collapsed, and ‹ › move you between emails. Search has filters (From, Unread, period) and suggestions, and “Download all” brings a message’s attachments as a zip. A wide HTML email shrinks to fit a phone screen. In “My settings” you have your own signature per mailbox, your own outreach cap, lower than the company’s, and your own labels and rules. A message to an unsubscribed address is now refused on every way of sending, and its chip turns red as soon as you type it. In Sent, the numbers on top are filters too (click Opens to see only opened emails), and source, reaction, status and period sit in one Filters button.',
    },
    features: ['email.view', 'email.trimitere', 'email.setari_proprii'],
  },
  {
    publishedAt: '2026-11-03T12:00:00+02:00',
    title: {
      ro: 'Mesaje: răspunsuri, reacții și obiecte trimise din aplicație',
      en: 'Messages: replies, reactions and objects sent from the app',
    },
    body: {
      ro: 'Poți răspunde la un mesaj (citatul te duce la original) și reacționa cu un emoji; pe telefon glisezi mesajul spre dreapta ca să răspunzi, iar apăsarea lungă deschide acțiunile. La ștergere ai 6 secunde să dai „Anulează”. Data de sus te lasă să sari la azi, la săptămâna trecută sau la o dată aleasă, iar linia „mesaje noi” arată unde ai rămas. Panoul conversației are membri, notificări oprite, poze, fișiere și căutare. Un client, o factură, un fir de email, un eveniment, un fișier din Arhivă sau o notiță se trimit în Mesaje din meniul lor, iar cine nu are acces la original poate apăsa „Cere acces”. În Profilul meu, la Afișare, apar „Mișcare” și „Ascunde sumele”.',
      en: 'You can reply to a message (the quote takes you to the original) and react with an emoji; on a phone you swipe a message right to reply, and a long press opens its actions. When you delete, you have 6 seconds to press “Undo”. The date at the top lets you jump to today, last week or a date you pick, and the “new messages” line shows where you left off. The conversation panel has members, mute, photos, files and search. A client, an invoice, an email thread, an event, an Archive file or a note can be sent to Messages from its menu, and whoever cannot open the original can press “Ask for access”. In My profile, under Display, you find “Motion” and “Hide amounts”.',
    },
    features: ['mesaje.view'],
  },
  {
    publishedAt: '2026-11-01T08:49:00+02:00',
    title: {
      ro: 'Filtrele goale se resetează dintr-un click',
      en: 'Empty filters reset in one click',
    },
    body: {
      ro: 'La Licitații, la istoricul Alertelor filtrat pe o regulă și la piața din Investiții, când filtrul nu lasă nimic pe ecran ai un buton care îl resetează. După ce adaugi un eveniment în Calendar, „Vezi” din mesajul de confirmare te duce la ziua lui, iar după ce transformi un prospect în client, te duce la Clienți.',
      en: 'In Tenders, in the Alerts history filtered by a rule and in the Investments market, when the filter leaves nothing on screen a button resets it. After you add a Calendar event, “View” in the confirmation takes you to its day, and after you turn a prospect into a client it takes you to Clients.',
    },
    features: [],
  },
  {
    publishedAt: '2026-11-01T08:38:00+02:00',
    title: {
      ro: 'Paginile se încarcă din meniu, înainte de click',
      en: 'Pages start loading from the menu, before you click',
    },
    body: {
      ro: 'Când treci cu mouse-ul peste o pagină din meniu, primele ei date se cer deja, așa că la click apar aproape imediat. Listele goale arată acum la fel peste tot, iar la Notițe, când căutarea nu găsește nimic, ai un buton care o golește. În Arhivă, după ce creezi un folder, „Vezi” din mesajul de confirmare te duce direct în el.',
      en: 'When you hover a page in the menu, its first data is already requested, so it shows almost at once when you click. Empty lists now look the same everywhere, and in Notes, when a search finds nothing, a button clears it. In Archive, after you create a folder, “View” in the confirmation takes you straight into it.',
    },
    features: [],
  },
  {
    publishedAt: '2026-10-31T12:05:00+02:00',
    title: {
      ro: 'Meniuri, selecție și scurtături ca într-o aplicație de pe calculator',
      en: 'Menus, selection and shortcuts like a desktop app',
    },
    body: {
      ro: 'În Email selectezi cu Shift + click un interval, iar acțiunile apar într-o bară plutitoare jos. Click dreapta pe un mesaj deschide meniul lui, iar după arhivare sau ștergere poți apăsa „Anulează”. Atașamentele se deschid peste pagină, cu ← → între ele. Apasă ? oriunde ca să vezi scurtăturile. Pe telefon, meniul ⋯ al unui rând urcă de jos, „Mai mult” la fel, mesajele de confirmare stau jos, lângă deget, și glisezi un mesaj spre stânga ca să-l ștergi. Paginile se deschid fără ecran gol: bara rămâne pe loc și conținutul apare când e gata. Pe un ecran îngust bara laterală arată doar iconițe, iar „Restrânge” de jos o strânge și pe monitor mare.',
      en: 'In Email, Shift + click selects a range and the actions show in a floating bar at the bottom. Right-click a message for its menu, and after archiving or deleting you can press “Undo”. Attachments open over the page, with ← → between them. Press ? anywhere to see the shortcuts. On a phone a row’s ⋯ menu rises from the bottom, so does “More”, confirmations sit at the bottom by your thumb, and you swipe a message left to delete it. Pages open with no blank screen: the bar stays put and the content shows when it is ready. On a narrow screen the sidebar shows icons only, and “Collapse” at its bottom folds it on a large monitor too.',
    },
    features: [],
  },
  {
    publishedAt: '2026-10-30T17:00:00+02:00',
    title: {
      ro: 'Contractele vin cu câmpuri de semnătură',
      en: 'Contracts come with signature fields',
    },
    body: {
      ro: 'Contractele, anexele și actele adiționale generate au deja câte un câmp gol de semnătură digitală deasupra fiecărei linii de semnătură. Deschizi PDF-ul în Adobe Reader, dai click pe câmp și alegi certificatul; cealaltă parte semnează la fel în câmpul ei.',
      en: 'Generated contracts, annexes and addenda now have an empty digital signature field above every signature line. Open the PDF in Adobe Reader, click the field and pick your certificate; the other party signs the same way in theirs.',
    },
    features: ['facturi.contracte'],
  },
  {
    publishedAt: '2026-10-30T15:00:00+02:00',
    title: {
      ro: 'Taxa de inițiere se calculează pe ore',
      en: 'The setup fee is worked out in hours',
    },
    body: {
      ro: 'În Calculator scrii câte ore estimezi pentru inițiere și o marjă de eroare; taxa e ore × tariful pe oră din Config preț. Un pachet costă acum suma modulelor lui minus un procent, iar în Config preț poți porni o reducere de campanie care se aplică la tot.',
      en: 'In the Calculator you enter the hours you expect setup to take and an error margin; the fee is hours × the hourly rate in Price config. A bundle now costs the sum of its modules minus a percentage, and Price config has a campaign discount that applies to everything.',
    },
    features: ['clienti.calculator', 'clienti.config-pret'],
  },
  {
    publishedAt: '2026-10-30T12:00:00+02:00',
    title: {
      ro: 'Niciun tabel nu mai iese din ecran',
      en: 'No table runs off the screen any more',
    },
    body: {
      ro: 'Toate tabelele încap pe telefon și pe tabletă, fără derulare în lateral: coloanele mai puțin importante se ascund, iar valorile lor apar sub titlul rândului. Pe ecran îngust, butoanele unui rând stau în meniul ⋯. Tab-urile trec pe al doilea rând, zilele din Calendar încap toate, pagina Module arată câte un rol pe telefon, iar în Email lista de foldere se deschide în locul listei de mesaje, nu lângă ea. Tabelele se potrivesc și la zoom în browser, cardurile cu cifre nu se mai strivesc, iar Licitații arată 10, 25 sau 50 pe pagină.',
      en: 'Every table fits a phone and a tablet with no sideways scrolling: the less important columns hide and their values show under the row title. On a narrow screen a row’s buttons sit in the ⋯ menu. Tabs wrap onto a second row, all the days in Calendar fit, the Modules page shows one role at a time on a phone, and in Email the folder list opens in place of the message list, not next to it. Tables also fit at browser zoom, number cards no longer get squeezed, and Tenders shows 10, 25 or 50 per page.',
    },
    features: [],
  },
  {
    publishedAt: '2026-10-30T10:00:00+02:00',
    title: {
      ro: 'Calendar, email și tabele mai bune pe telefon',
      en: 'Calendar, email and tables that work better on a phone',
    },
    body: {
      ro: 'Un eveniment care se repetă își păstrează regula când îl editezi, iar formularul are „Repetă la fiecare” (de exemplu, din 2 în 2 săptămâni). Când tragi o apariție, aplicația întreabă dacă muți toată seria. Vederea pe săptămână arată toate cele 24 de ore și pune evenimentele suprapuse unul lângă altul. Un email se poate amâna din fir sau din selecție, iar emailurile late se micșorează pe telefon. Tabelele încap pe ecran îngust: coloanele mai puțin importante se ascund, iar valorile lor apar pe un rând mic sub titlu. Pe Android, butonul Înapoi închide întâi dialogul, apoi revine la pagina anterioară (cere aplicația reinstalată), iar notificările pentru emailuri citite pe alt dispozitiv dispar când deschizi aplicația.',
      en: 'A repeating event keeps its rule when you edit it, and the form has “Repeat every” (for example, every 2 weeks). When you drag an occurrence, the app asks whether to move the whole series. The week view shows all 24 hours and puts overlapping events side by side. An email can be snoozed from the thread or from a selection, and wide emails shrink to fit a phone. Tables fit a narrow screen: the less important columns hide and their values show on a small line under the title. On Android, Back first closes the dialog, then goes to the previous page (needs the app reinstalled), and notifications for emails you read on another device go away when you open the app.',
    },
    features: [],
  },
  {
    publishedAt: '2026-10-29T20:00:00+02:00',
    title: {
      ro: 'Datele firmei se completează din Setări',
      en: 'The company details are set in Settings',
    },
    body: {
      ro: 'Facturile, declarațiile D301/D390 și contractele își iau acum datele firmei din Setări → Date firmă, nu din configurarea serverului. Fișa are câmpuri noi: plătitor de TVA, reprezentant, declarant, cod poștal, fus orar și monedă. Datele și orele din aplicație se arată în fusul firmei.',
      en: 'Invoices, the D301/D390 declarations and contracts now take the company details from Settings → Company details, not from the server configuration. The sheet has new fields: VAT registered, representative, declarant, postal code, time zone and currency. Dates and times in the app are shown in the company’s time zone.',
    },
    features: ['setari.firma'],
  },
  {
    publishedAt: '2026-10-26T20:00:00+02:00',
    title: {
      ro: 'Apeluri video din VanaDash',
      en: 'Video calls from VanaDash',
    },
    body: {
      ro: 'Pagina Apeluri creează un apel și îți copiază linkul. Cine primește linkul intră din browser, fără cont; tu intri din listă, cu „Intră”. Apelul se încheie pentru toți din pagina lui sau din rândul din listă.',
      en: 'The Calls page creates a call and copies its link. Whoever gets the link joins from the browser, with no account; you join from the list, with “Join”. You end the call for everyone from its page or from its row in the list.',
    },
    features: ['apeluri.view'],
  },
  {
    publishedAt: '2026-10-24T20:00:00+03:00',
    title: {
      ro: 'Emailurile ANAF despre SPV se sortează singure',
      en: 'ANAF emails about the SPV sort themselves',
    },
    body: {
      ro: 'Emailurile „Documente noi SPV” care conțin doar fișa rol sau duplicate se arhivează singure. Recipisele primesc eticheta ANAF, iar o recipisă D301 sau D390 apare în Declarații ca „Recipisă primită”. Orice alt document din SPV (decizii, notificări, erori) și răspunsurile la formularul 150 rămân necitite, cu eticheta ANAF, și îți vin ca alertă.',
      en: '“Documente noi SPV” emails that only carry the fiscal record or duplicates archive themselves. Receipts get the ANAF label, and a D301 or D390 receipt shows in Declarations as “Receipt received”. Any other SPV document (decisions, notices, errors) and the answers to form 150 stay unread, labelled ANAF, and reach you as an alert.',
    },
    features: ['facturi.declaratii'],
  },
  {
    publishedAt: '2026-10-24T18:00:00+03:00',
    title: {
      ro: 'Indexul din SPV se păstrează lângă declarație',
      en: 'The SPV index is kept next to the declaration',
    },
    body: {
      ro: 'Sub D301 și D390 e un câmp „Index SPV”. Pui acolo indexul primit după upload și luna apare ca depusă; din acel moment nu mai primești memento-ul de termen pentru ea.',
      en: 'D301 and D390 each have an “SPV index” field. Enter the index you get after the upload and the month shows as filed; the deadline reminder for it stops.',
    },
    features: ['facturi.declaratii'],
  },
  {
    publishedAt: '2026-10-24T16:00:00+03:00',
    title: {
      ro: 'Abonamentele nu mai intră singure în declarații',
      en: 'Subscriptions no longer go into declarations on their own',
    },
    body: {
      ro: 'Un abonament recurent apare în Declarații ca „fără factură” și nu intră în D301 sau D390 până nu îi pui cu creionul numărul, data și suma de pe factura reală. D301 se completează acum pe codul de TVA primit la înregistrarea pe art. 317, ca la contabilă.',
      en: 'A recurring subscription shows up in Declarations as “no invoice” and stays out of D301 and D390 until you use the pencil to set the number, date and amount from the real invoice. D301 is now filled in on the VAT code issued for the art. 317 registration, as the accountant does.',
    },
    features: ['facturi.declaratii'],
  },
  {
    publishedAt: '2026-10-24T14:00:00+03:00',
    title: {
      ro: 'Liniile din declarații se pot corecta pe loc',
      en: 'Declaration lines can be corrected in place',
    },
    body: {
      ro: 'În Facturi → Declarații, creionul de pe fiecare rând îți lasă să pui numărul facturii, data și suma de pe factura reală, sau să scoți linia când furnizorul a facturat deja TVA. Formularele ies acum cu majuscule, iar la D390 câmpul Luna apare completat.',
      en: 'In Invoices → Declarations, the pencil on each row lets you set the invoice number, date and amount from the real invoice, or take the line out when the supplier already charged VAT. The forms now come out in capitals, and the Month field in D390 is filled in.',
    },
    features: ['facturi.declaratii'],
  },
  {
    publishedAt: '2026-10-24T12:00:00+03:00',
    title: {
      ro: 'D301 și D390 se descarcă acum ca PDF pentru SPV',
      en: 'D301 and D390 now download as a PDF for SPV',
    },
    body: {
      ro: 'În Facturi → Declarații, butonul PDF îți dă formularul ANAF deja completat. Îl deschizi în Adobe Acrobat Reader, apeși Validare, semnezi și îl încarci în SPV. Am corectat și XML-ul după declarațiile depuse de contabilă: la D301 serviciile din UE apar și la secțiunea 4, nu doar la 4.1, iar la D390 sumele sunt în lei întregi, câte un rând pe furnizor.',
      en: 'In Invoices → Declarations, the PDF button gives you the ANAF form already filled in. Open it in Adobe Acrobat Reader, press Validare, sign and upload it to SPV. The XML is also fixed to match the returns the accountant filed: in D301 EU services now appear in section 4 as well, not only in 4.1, and D390 amounts are whole lei, one row per supplier.',
    },
    features: ['facturi.declaratii'],
  },
  {
    publishedAt: '2026-10-23T02:00:00+03:00',
    title: {
      ro: 'Asistentul poate folosi și modelele de pe serverul nostru',
      en: 'The assistant can also use the models on our own server',
    },
    body: {
      ro: 'În Setări → Asistent apare „Local (llama.cpp)”, oprit implicit. Pornit și cu adresa serverului completată, modelele lui apar în lista din Asistent. Nu primesc tool-uri și nici datele din aplicație, deci sunt bune pentru texte: emailuri, rezumate, liste pe care le lipești în mesaj. Răspund încet; dacă serverul e oprit, mesajul îți spune asta.',
      en: 'Settings → Assistant has a “Local (llama.cpp)” card, off by default. Switched on and given the server address, its models show up in the Assistant list. They get no tools and none of the app data, so they are good for text: emails, summaries, lists you paste into the message. They answer slowly; if the server is off, the message says so.',
    },
    features: ['setari.asistent'],
  },
  {
    publishedAt: '2026-10-19T11:40:00+03:00',
    title: {
      ro: 'Mesajele arată ca în WhatsApp',
      en: 'Messages look like WhatsApp',
    },
    body: {
      ro: 'Fiecare mesaj are bula lui, ale tale în dreapta, cu ora și bifele: una pentru trimis, două pentru livrat, două albastre pentru văzut. Conversația se deschide la ultimul mesaj și rămâne acolo cât se încarcă pozele. Pozele din fir se încarcă mici și rămân pe telefon; la deschidere vezi originalul.',
      en: 'Each message has its own bubble, yours on the right, with the time and the ticks: one for sent, two for delivered, two blue ones for seen. A conversation opens at the last message and stays there while the photos load. Photos in the thread load small and stay on the phone; opening one shows the original.',
    },
    features: ['mesaje.view'],
  },
  {
    publishedAt: '2026-10-19T09:30:00+03:00',
    title: {
      ro: 'Fiecare prospect are un responsabil',
      en: 'Every prospect has an owner',
    },
    body: {
      ro: 'În Clienți → Prospectare, coloana Responsabil spune care coleg lucrează pe firmă, ca să nu o sune doi oameni. „Ai mei” arată doar prospecții tăi. Schimbarea responsabilului apare în Istoric.',
      en: 'In Clients → Prospecting, the Owner column says which colleague works the company, so two people do not call it. “Mine” shows only your prospects. A change of owner shows up in History.',
    },
    features: ['clienti.view'],
  },
  {
    publishedAt: '2026-10-19T09:29:00+03:00',
    title: {
      ro: 'Ghid pentru Profilul meu și ecrane care încap pe telefon',
      en: 'A guide for My profile, and screens that fit the phone',
    },
    body: {
      ro: 'Profilul meu are „?” lângă titlu, cu pașii pentru limbă, parolă și notificări. Echipa și Modulele nu mai fug în lateral pe telefon: tabelul se derulează în cardul lui. Pe Investiții, când lipsesc cheile de date, pagina spune de ce nu apar prețurile.',
      en: 'My profile has a “?” next to the title, with the steps for language, password and notifications. Team and Modules no longer slide sideways on the phone: the table scrolls inside its card. On Investments, when the data keys are missing, the page says why prices do not show.',
    },
    features: [],
  },
  {
    publishedAt: '2026-10-19T07:30:00+03:00',
    title: {
      ro: 'Contractele se descarcă și goale',
      en: 'Contracts can be downloaded blank',
    },
    body: {
      ro: 'În Clienți → Contracte, cardul cu șabloane are trei butoane: contractul, anexa de prețuri și actul adițional, ca PDF fără un client anume. Datele firmei și termenii sunt completați, câmpurile clientului rămân linii punctate.',
      en: 'In Clients → Contracts, the templates card has three buttons: the contract, the price annex and the addendum, as a PDF without a particular client. The company details and terms are filled in, the client\'s fields are dotted lines.',
    },
    features: ['facturi.contracte'],
  },
  {
    publishedAt: '2026-10-19T07:29:00+03:00',
    title: {
      ro: 'Token-ul ANAF se reînnoiește și la cerere',
      en: 'The ANAF token can be refreshed on demand',
    },
    body: {
      ro: 'Alerta „Token-ul ANAF expiră” apare doar dacă mai sunt sub 24 de ore, adică doar când reînnoirea automată de noapte n-a reușit. Până acum venea cu o săptămână înainte, deși nu era nimic de făcut. Pe cardul ANAF din Setări e și un buton „Reînnoiește acum”.',
      en: 'The “ANAF token expires” alert only appears with under 24 hours left, that is only when the automatic overnight refresh has failed. Until now it came a week ahead, with nothing to do. The ANAF card in Settings also has a “Refresh now” button.',
    },
    features: ['facturi.anaf'],
  },
  {
    publishedAt: '2026-10-13T08:20:00+03:00',
    title: {
      ro: 'Aplicația e și în engleză',
      en: 'The app is also in English',
    },
    body: {
      ro: 'Din Profilul meu, la Afișare, alegi limba interfeței și moneda în care vezi totalurile (lei, euro sau dolari). Sumele convertite au „≈” în față și folosesc cursul BNR din ziua fiecărei înregistrări. Facturile și declarațiile rămân în lei și în română.',
      en: 'In My profile, under Display, you pick the interface language and the currency totals are shown in (lei, euros or dollars). Converted amounts have “≈” in front and use the BNR rate of each record\'s day. Invoices and declarations stay in lei and in Romanian.',
    },
    features: [],
  },
  {
    publishedAt: '2026-10-12T23:30:00+03:00',
    title: {
      ro: 'Atașamentele din emailuri se descarcă',
      en: 'Email attachments are downloaded',
    },
    body: {
      ro: 'Un atașament primit pe email care nu e poză, PDF sau text se descarcă în loc să se deschidă în pagină. Un fișier HTML trimis de cineva din afară nu mai rulează în aplicație.',
      en: 'An attachment received by email that is not an image, a PDF or text is downloaded instead of opening in the page. An HTML file sent by someone outside no longer runs in the app.',
    },
    features: ['email.view'],
  },
  {
    publishedAt: '2026-10-12T23:00:00+03:00',
    title: {
      ro: 'Șabloanele de contract se salvează din nou',
      en: 'Contract templates save again',
    },
    body: {
      ro: 'Salvarea unui șablon de contract era refuzată când textul folosea datele prestatorului sau preavizul de reziliere. Acum trece. „Restaurează originalul” spune că pune în loc textul de exemplu și că textul tău nu mai poate fi recuperat.',
      en: 'Saving a contract template was refused when the text used the provider\'s details or the termination notice. It now goes through. “Restore the original” says that it puts the example text in place and that your text cannot be recovered.',
    },
    features: ['facturi.contracte'],
  },
  {
    publishedAt: '2026-10-12T11:00:00+03:00',
    title: {
      ro: 'Suport, ghiduri și noutăți',
      en: 'Support, guides and updates',
    },
    body: {
      ro: 'Din meniul contului poți deschide un tichet către Vanadium, citi ghidurile paginilor pe care le folosești și vedea ce s-a schimbat. Semnul „?” din antetul unei pagini duce la ghidurile ei.',
      en: 'From the account menu you can open a ticket to Vanadium, read the guides of the pages you use and see what changed. The “?” in a page header leads to its guides.',
    },
    features: [],
  },
  {
    publishedAt: '2026-10-12T10:00:00+03:00',
    title: {
      ro: 'Numere de contract rezervate',
      en: 'Reserved contract numbers',
    },
    body: {
      ro: 'În Facturi, la Contracte, ții o listă cu numerele de contract ocupate în afara aplicației. Sugestia de la un client nou le sare, iar un număr rezervat scris de mână e semnalat sub câmp.',
      en: 'In Invoices, under Contracts, you keep a list of the contract numbers taken outside the app. The suggestion for a new client skips them, and a reserved number typed by hand is flagged below the field.',
    },
    features: ['facturi.contracte'],
  },
  {
    publishedAt: '2026-10-02T18:00:00+03:00',
    title: {
      ro: 'Poze și videouri în Mesaje',
      en: 'Photos and videos in Messages',
    },
    body: {
      ro: 'Pozele și videourile se deschid peste conversație, cu galerie între ele. Mesajele tale stau pe dreapta, iar meniul „⋯” de lângă un mesaj îl editează sau îl șterge.',
      en: 'Photos and videos open over the conversation, with a gallery between them. Your messages sit on the right, and the “⋯” menu next to a message edits or deletes it.',
    },
    features: ['mesaje.view'],
  },
  {
    publishedAt: '2026-10-01T18:00:00+03:00',
    title: {
      ro: 'Arhivă și calendar pe om',
      en: 'Archive and calendar per person',
    },
    body: {
      ro: 'Fiecare are spațiul lui în Arhivă și calendarul lui. Un folder sau un calendar se partajează cu un coleg, cu drept de a vedea sau de a edita. Un eveniment cu participanți apare în calendarul fiecăruia.',
      en: 'Everyone has their own space in the Archive and their own calendar. A folder or a calendar is shared with a colleague, with the right to view or to edit. An event with attendees shows up in each person\'s calendar.',
    },
    features: ['arhiva.view', 'calendar.view'],
  },
  {
    publishedAt: '2026-10-01T10:00:00+03:00',
    title: {
      ro: 'Mesaje',
      en: 'Messages',
    },
    body: {
      ro: 'Conversații directe și de grup, în timp real, cu atașamente de până la 15 MB și notificări pe telefon.',
      en: 'Direct and group conversations, in real time, with attachments of up to 15 MB and notifications on the phone.',
    },
    features: ['mesaje.view'],
  },
]

export const RELEASES: Release[] = SOURCES.map((release) => ({
  ...release,
  title: localized(release.title),
  body: localized(release.body),
}))

export function visibleReleases(can: (feature: FeatureKey) => boolean): Release[] {
  return RELEASES.filter((release) => release.features.length === 0 || release.features.some(can))
}

export function isUnseen(release: Release, seenAt: string | null): boolean {
  return seenAt === null || Date.parse(release.publishedAt) > Date.parse(seenAt)
}
