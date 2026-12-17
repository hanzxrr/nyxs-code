import type { UpdateCardSpec } from "@/lib/updateCard";

export interface ChangelogEntry {
  version: string;
  date: string;
  added?: string[];
  fixed?: string[];
  improved?: string[];
  /** The slides of the card that offers this version, with their demos (skill
   *  `nyxs-update-card`). Plain JSON-like literal: `scripts/release-notes.mjs` evaluates it. */
  card?: UpdateCardSpec;
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    "version": "0.9.12",
    "date": "December 17, 2026",
    "added": [
      "Five illustrated themes of Nyxs' own in Settings › Appearance: Luna Carmesí, Tinta y Arce, Eclipse de Plata, Santuario de Oro and Cerezos de Medianoche, each with its own colors and particles that stay out of the chat. Cerezos de Medianoche comes on by default.",
      "Each theme keeps its own background, text and accent colors, which you can change in Appearance and reset."
    ],
    "improved": [
      "The window turns light or dark with the theme you pick, and the Theme switch shows which.",
      "/custom-theme and its scenes are gone, replaced by the new themes: their plugins are uninstalled once, and a theme the agent writes for a session still shows in it.",
      "The account menu opens one submenu at a time, and hovering it no longer redraws the sidebar.",
      "In the room, a message's reply and pin buttons appear over its corner instead of taking room beside it."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Five illustrated themes",
            "es-ES": "Cinco temas ilustrados",
            "fr-FR": "Cinq thèmes illustrés",
            "de-DE": "Fünf illustrierte Themes",
            "it-IT": "Cinque temi illustrati",
            "pt-BR": "Cinco temas ilustrados",
            "id-ID": "Lima tema ilustrasi",
            "ja-JP": "5つのイラストテーマ",
            "ko-KR": "일러스트 테마 5종",
            "hi-IN": "पाँच चित्रित थीम"
          },
          "desc": {
            "en-US": "Pick one in Settings › Appearance. Cerezos de Medianoche comes on first.",
            "es-ES": "Elige uno en Ajustes › Apariencia. Cerezos de Medianoche viene activado.",
            "fr-FR": "Choisis-en un dans Réglages › Apparence. Cerezos de Medianoche par défaut.",
            "de-DE": "Wähl eins unter Einstellungen › Darstellung. Standard: Cerezos de Medianoche.",
            "it-IT": "Scegline uno in Impostazioni › Aspetto. Di base c'è Cerezos de Medianoche.",
            "pt-BR": "Escolha um em Ajustes › Aparência. Cerezos de Medianoche vem ativado.",
            "id-ID": "Pilih di Pengaturan › Tampilan. Cerezos de Medianoche aktif bawaan.",
            "ja-JP": "設定 › 外観で選べます。最初は Cerezos de Medianoche です。",
            "ko-KR": "설정 › 모양에서 고르세요. 기본은 Cerezos de Medianoche입니다.",
            "hi-IN": "सेटिंग › रूप में चुनें। शुरू में Cerezos de Medianoche चालू है।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "think",
                "label": {
                  "en-US": "Picking a theme",
                  "es-ES": "Eligiendo tema",
                  "fr-FR": "Choix du thème",
                  "de-DE": "Wählt ein Theme",
                  "it-IT": "Sceglie il tema",
                  "pt-BR": "Escolhendo tema",
                  "id-ID": "Memilih tema",
                  "ja-JP": "テーマを選択中",
                  "ko-KR": "테마 고르는 중",
                  "hi-IN": "थीम चुन रहे"
                }
              },
              {
                "pose": "celebrate",
                "label": {
                  "en-US": "Luna Carmesí",
                  "es-ES": "Luna Carmesí",
                  "fr-FR": "Luna Carmesí",
                  "de-DE": "Luna Carmesí",
                  "it-IT": "Luna Carmesí",
                  "pt-BR": "Luna Carmesí",
                  "id-ID": "Luna Carmesí",
                  "ja-JP": "Luna Carmesí",
                  "ko-KR": "Luna Carmesí",
                  "hi-IN": "Luna Carmesí"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Colors for each theme",
            "es-ES": "Colores por tema",
            "fr-FR": "Couleurs par thème",
            "de-DE": "Farben pro Theme",
            "it-IT": "Colori per tema",
            "pt-BR": "Cores por tema",
            "id-ID": "Warna per tema",
            "ja-JP": "テーマごとの色",
            "ko-KR": "테마별 색상",
            "hi-IN": "हर थीम के रंग"
          },
          "desc": {
            "en-US": "Change a theme's background, text and accent. Each keeps its own, with a reset.",
            "es-ES": "Cambia el fondo, el texto y el acento. Cada tema guarda los suyos.",
            "fr-FR": "Change le fond, le texte et l'accent. Chaque thème garde les siens.",
            "de-DE": "Ändere Hintergrund, Text und Akzent. Jedes Theme merkt sich seine.",
            "it-IT": "Cambia sfondo, testo e accento. Ogni tema tiene i suoi.",
            "pt-BR": "Mude o fundo, o texto e o destaque. Cada tema guarda os seus.",
            "id-ID": "Ubah latar, teks, dan aksen. Tiap tema menyimpan warnanya sendiri.",
            "ja-JP": "背景・文字・アクセントを変更でき、テーマごとに保存されます。",
            "ko-KR": "배경, 글자, 강조 색을 바꾸면 테마마다 따로 저장됩니다.",
            "hi-IN": "बैकग्राउंड, टेक्स्ट और एक्सेंट बदलें। हर थीम अपने रंग रखती है।"
          },
          "scene": { "kind": "icon", "icon": "palette" }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "そのほか",
            "ko-KR": "그 밖에",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "The new themes replace /custom-theme, and the account menu is smoother.",
            "es-ES": "Los temas nuevos sustituyen a /custom-theme y el menú de cuenta va más fluido.",
            "fr-FR": "Les nouveaux thèmes remplacent /custom-theme et le menu du compte est plus fluide.",
            "de-DE": "Die neuen Themes ersetzen /custom-theme, das Kontomenü läuft flüssiger.",
            "it-IT": "I nuovi temi sostituiscono /custom-theme e il menu account è più fluido.",
            "pt-BR": "Os novos temas substituem o /custom-theme e o menu da conta ficou mais fluido.",
            "id-ID": "Tema baru menggantikan /custom-theme, dan menu akun lebih mulus.",
            "ja-JP": "新テーマが /custom-theme に代わり、アカウントメニューも滑らかに。",
            "ko-KR": "새 테마가 /custom-theme를 대신하고, 계정 메뉴가 더 매끄러워졌어요.",
            "hi-IN": "नई थीम /custom-theme की जगह लेती हैं, और अकाउंट मेनू ज़्यादा सहज है।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "improved",
                "text": {
                  "en-US": "One submenu of the account menu at a time",
                  "es-ES": "Un submenú de la cuenta a la vez",
                  "fr-FR": "Un sous-menu du compte à la fois",
                  "de-DE": "Im Kontomenü ein Untermenü zugleich",
                  "it-IT": "Un sottomenu dell'account alla volta",
                  "pt-BR": "Um submenu da conta por vez",
                  "id-ID": "Satu submenu akun sekaligus",
                  "ja-JP": "アカウントのサブメニューは一つずつ",
                  "ko-KR": "계정 하위 메뉴는 한 번에 하나",
                  "hi-IN": "अकाउंट का एक सबमेनू एक बार में"
                }
              },
              {
                "tag": "improved",
                "text": {
                  "en-US": "Room buttons sit over the message's corner",
                  "es-ES": "Los botones de la sala, sobre la esquina",
                  "fr-FR": "Les boutons du salon sur le coin du message",
                  "de-DE": "Raum-Knöpfe über der Ecke der Nachricht",
                  "it-IT": "I pulsanti della stanza sull'angolo",
                  "pt-BR": "Botões da sala sobre o canto da mensagem",
                  "id-ID": "Tombol ruang di atas sudut pesan",
                  "ja-JP": "ルームのボタンはメッセージの角に",
                  "ko-KR": "룸 버튼이 메시지 모서리 위에",
                  "hi-IN": "रूम के बटन संदेश के कोने पर"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.9.11",
    "date": "December 16, 2026",
    "added": [
      "The chat shows how fast the model writes: live in the status line while it works, and the average on the finished reply."
    ],
    "improved": [
      "With Claude Code, a new session starts getting ready as you type its first message, so the first reply comes sooner."
    ],
    "fixed": [
      "A command that runs longer than two minutes, like a build or a test run, no longer ends the turn with \"Chunk timeout of 120000ms exceeded\" and cancels the command."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "See how fast it writes",
            "es-ES": "Velocidad de escritura",
            "fr-FR": "Vitesse d'écriture",
            "de-DE": "Schreibtempo im Blick",
            "it-IT": "Velocità di scrittura",
            "pt-BR": "Velocidade de escrita",
            "id-ID": "Kecepatan menulis",
            "ja-JP": "書く速さを表示",
            "ko-KR": "작성 속도 표시",
            "hi-IN": "लिखने की गति"
          },
          "desc": {
            "en-US": "The status line shows tokens per second live, and each reply its average.",
            "es-ES": "La línea de estado muestra los tokens por segundo y cada respuesta su media.",
            "fr-FR": "La ligne d'état montre les jetons par seconde, et chaque réponse sa moyenne.",
            "de-DE": "Die Statuszeile zeigt Tokens pro Sekunde, jede Antwort ihren Schnitt.",
            "it-IT": "La riga di stato mostra i token al secondo e ogni risposta la sua media.",
            "pt-BR": "A linha de status mostra tokens por segundo e cada resposta sua média.",
            "id-ID": "Baris status menampilkan token per detik, dan tiap balasan rata-ratanya.",
            "ja-JP": "ステータス行に毎秒のトークン数、各返信にその平均を表示します。",
            "ko-KR": "상태 줄에 초당 토큰 수를, 각 답변에 평균을 보여 줍니다.",
            "hi-IN": "स्टेटस लाइन में प्रति सेकंड टोकन, और हर जवाब में उसका औसत दिखता है।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "think",
                "label": {
                  "en-US": "Thinking…",
                  "es-ES": "Pensando…",
                  "fr-FR": "Réflexion…",
                  "de-DE": "Denkt nach…",
                  "it-IT": "Ci penso…",
                  "pt-BR": "Pensando…",
                  "id-ID": "Berpikir…",
                  "ja-JP": "考え中…",
                  "ko-KR": "생각 중…",
                  "hi-IN": "सोच रहा है…"
                }
              },
              {
                "pose": "code",
                "label": {
                  "en-US": "48 tok/s",
                  "es-ES": "48 tok/s",
                  "fr-FR": "48 tok/s",
                  "de-DE": "48 tok/s",
                  "it-IT": "48 tok/s",
                  "pt-BR": "48 tok/s",
                  "id-ID": "48 tok/s",
                  "ja-JP": "48 tok/s",
                  "ko-KR": "48 tok/s",
                  "hi-IN": "48 tok/s"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Long builds keep going",
            "es-ES": "Sin cortes en comandos",
            "fr-FR": "Longs builds sans coupure",
            "de-DE": "Lange Builds laufen durch",
            "it-IT": "Build lunghi senza stop",
            "pt-BR": "Builds longos sem cortes",
            "id-ID": "Build lama tak terputus",
            "ja-JP": "長いビルドも途切れない",
            "ko-KR": "긴 빌드도 끊기지 않음",
            "hi-IN": "लंबे बिल्ड अब नहीं रुकते"
          },
          "desc": {
            "en-US": "A command over two minutes no longer ends the turn with a chunk timeout.",
            "es-ES": "Un comando de más de dos minutos ya no corta el turno con un error de tiempo.",
            "fr-FR": "Une commande de plus de deux minutes ne coupe plus le tour sur un délai dépassé.",
            "de-DE": "Befehle über zwei Minuten beenden den Zug nicht mehr mit einem Timeout.",
            "it-IT": "Un comando oltre i due minuti non chiude più il turno con un timeout.",
            "pt-BR": "Um comando de mais de dois minutos não encerra mais o turno com timeout.",
            "id-ID": "Perintah lebih dari dua menit tak lagi menghentikan giliran karena timeout.",
            "ja-JP": "2分を超えるコマンドでも、タイムアウトでターンが終わらなくなりました。",
            "ko-KR": "2분 넘는 명령도 더 이상 시간 초과로 턴이 끝나지 않습니다.",
            "hi-IN": "दो मिनट से लंबा कमांड अब टाइमआउट से टर्न खत्म नहीं करता।"
          },
          "scene": {
            "kind": "terminal",
            "lines": [
              { "kind": "cmd", "text": "cargo build --release" },
              { "kind": "out", "text": "Compiling 412 crates…" },
              { "kind": "ok", "text": "Finished in 3m 12s" }
            ]
          }
        },
        {
          "title": {
            "en-US": "Claude Code starts sooner",
            "es-ES": "Claude Code arranca antes",
            "fr-FR": "Claude Code part plus tôt",
            "de-DE": "Claude Code startet eher",
            "it-IT": "Claude Code parte prima",
            "pt-BR": "Claude Code inicia antes",
            "id-ID": "Claude Code lebih cepat",
            "ja-JP": "Claude Code がすぐ起動",
            "ko-KR": "Claude Code 더 빠른 시작",
            "hi-IN": "Claude Code जल्दी शुरू"
          },
          "desc": {
            "en-US": "In a new session it gets ready as you type, so the first reply comes sooner.",
            "es-ES": "En una sesión nueva se prepara mientras escribes y la primera respuesta llega antes.",
            "fr-FR": "Dans une nouvelle session, il se prépare pendant que vous tapez.",
            "de-DE": "In einer neuen Sitzung startet es beim Tippen, die erste Antwort kommt früher.",
            "it-IT": "In una nuova sessione si prepara mentre scrivi: la prima risposta arriva prima.",
            "pt-BR": "Numa sessão nova ele se prepara enquanto você digita e responde antes.",
            "id-ID": "Di sesi baru ia bersiap saat Anda mengetik, jadi balasan pertama lebih cepat.",
            "ja-JP": "新しいセッションでは入力中に準備が始まり、最初の返信が早く届きます。",
            "ko-KR": "새 세션에서는 입력하는 동안 준비해 첫 답변이 더 빨리 옵니다.",
            "hi-IN": "नए सेशन में यह आपके टाइप करते ही तैयार होता है, पहला जवाब जल्दी आता है।"
          },
          "scene": {
            "kind": "reactions",
            "steps": [
              {
                "pose": "code",
                "text": {
                  "en-US": "fix the login bug",
                  "es-ES": "arregla el login",
                  "fr-FR": "corrige la connexion",
                  "de-DE": "fix den login",
                  "it-IT": "sistema il login",
                  "pt-BR": "arruma o login",
                  "id-ID": "perbaiki login",
                  "ja-JP": "ログインを直して",
                  "ko-KR": "로그인 고쳐 줘",
                  "hi-IN": "लॉगिन ठीक करो"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.9.10",
    "date": "December 16, 2026",
    "added": [
      "A new finish for the window: the title bar and sidebar form one frame, and the chat sits in it as a card with a rounded corner. With glass themes the frame is one piece, without a seam."
    ],
    "improved": [
      "Model replies start sooner: every step of a turn reuses one connection to the provider instead of opening a new one.",
      "Turns get ready faster: what a request waits for is prepared at once, and a long chat is summarized after the turn before instead of making the next one wait.",
      "Requests send fewer tokens and hit the prompt cache more often: sub-agents and forks reuse it, Claude through OpenRouter, Vercel and Zen is cached, and the visuals guide is read only when needed.",
      "A failed request is retried briefly and the chat says so, and a reply that stops arriving ends instead of hanging.",
      "With nobody using it, Nyxs does far less: plan usage, PR checks and routines stop polling, and after a minute the theme's scene, the mascot and the update card rest.",
      "Language servers and PowerShell hosts unused for a while close and free their memory; YouTube Music paused for ten minutes lets its page go and picks up where it was.",
      "The terminal draws with the GPU, so heavy output weighs about three times less on the window.",
      "Typing, resizing the sidebar, builds writing files and a website open in the side panel no longer make the window redo work it didn't need.",
      "Reopening a chat and going back to a session are quicker: chats load in one pass and code highlighting is reused.",
      "When a session messages another, the reply comes back to it on its own."
    ],
    "fixed": [
      "A website in the side panel follows its edge live while you drag it, instead of covering the chat or keeping its old width until you let go."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Replies start sooner",
            "es-ES": "Respuestas más rápidas",
            "fr-FR": "Réponses plus rapides",
            "de-DE": "Schnellere Antworten",
            "it-IT": "Risposte più rapide",
            "pt-BR": "Respostas mais rápidas",
            "id-ID": "Balasan lebih cepat",
            "ja-JP": "応答がより速く",
            "ko-KR": "더 빨라진 응답",
            "hi-IN": "जवाब जल्दी शुरू"
          },
          "desc": {
            "en-US": "Every step reuses one connection to the model, and a turn gets ready all at once.",
            "es-ES": "Cada paso reusa la conexión con el modelo y el turno se prepara todo a la vez.",
            "fr-FR": "Chaque étape réutilise la connexion au modèle et le tour se prépare d'un coup.",
            "de-DE": "Jeder Schritt nutzt dieselbe Verbindung zum Modell, alles startet gleichzeitig.",
            "it-IT": "Ogni passo riusa la connessione al modello e il turno si prepara tutto insieme.",
            "pt-BR": "Cada passo reusa a conexão com o modelo e o turno se prepara de uma vez.",
            "id-ID": "Tiap langkah memakai ulang koneksi ke model, dan giliran disiapkan sekaligus.",
            "ja-JP": "各ステップがモデルへの接続を再利用し、ターンの準備も一度に進みます。",
            "ko-KR": "각 단계가 모델 연결을 재사용하고, 턴 준비도 한 번에 진행됩니다.",
            "hi-IN": "हर कदम मॉडल से वही कनेक्शन दोबारा लेता है, और तैयारी एक साथ होती है।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "think",
                "label": {
                  "en-US": "Thinking…",
                  "es-ES": "Pensando…",
                  "fr-FR": "Réflexion…",
                  "de-DE": "Denkt nach…",
                  "it-IT": "Ci penso…",
                  "pt-BR": "Pensando…",
                  "id-ID": "Berpikir…",
                  "ja-JP": "考え中…",
                  "ko-KR": "생각 중…",
                  "hi-IN": "सोच रहा है…"
                }
              },
              {
                "pose": "code",
                "label": {
                  "en-US": "Replying…",
                  "es-ES": "Respondiendo…",
                  "fr-FR": "Réponse…",
                  "de-DE": "Antwortet…",
                  "it-IT": "Rispondo…",
                  "pt-BR": "Respondendo…",
                  "id-ID": "Membalas…",
                  "ja-JP": "返信中…",
                  "ko-KR": "답변 중…",
                  "hi-IN": "जवाब दे रहा है…"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Fewer tokens per request",
            "es-ES": "Menos tokens por petición",
            "fr-FR": "Moins de tokens envoyés",
            "de-DE": "Weniger Tokens",
            "it-IT": "Meno token per richiesta",
            "pt-BR": "Menos tokens por pedido",
            "id-ID": "Lebih sedikit token",
            "ja-JP": "トークンを削減",
            "ko-KR": "요청당 토큰 감소",
            "hi-IN": "हर अनुरोध में कम टोकन"
          },
          "desc": {
            "en-US": "Sub-agents reuse the prompt cache, and Claude via OpenRouter caches too.",
            "es-ES": "Los subagentes reusan la caché del prompt, y Claude por OpenRouter o Vercel también.",
            "fr-FR": "Les sous-agents réutilisent le cache, et Claude via OpenRouter ou Vercel aussi.",
            "de-DE": "Sub-Agenten nutzen den Prompt-Cache, Claude über OpenRouter oder Vercel ebenso.",
            "it-IT": "I sub-agenti riusano la cache del prompt, e anche Claude via OpenRouter o Vercel.",
            "pt-BR": "Subagentes reusam o cache do prompt, e o Claude via OpenRouter ou Vercel também.",
            "id-ID": "Sub-agen memakai ulang cache prompt, juga Claude lewat OpenRouter atau Vercel.",
            "ja-JP": "サブエージェントもキャッシュを再利用し、OpenRouter や Vercel 経由の Claude も対象です。",
            "ko-KR": "서브 에이전트도 캐시를 재사용하고, OpenRouter·Vercel 경유 Claude도 캐시됩니다.",
            "hi-IN": "सब-एजेंट कैश दोबारा लेते हैं, और OpenRouter या Vercel वाला Claude भी।"
          },
          "scene": { "kind": "icon", "icon": "gauge" }
        },
        {
          "title": {
            "en-US": "A new window finish",
            "es-ES": "Nuevo acabado de ventana",
            "fr-FR": "Nouvelle finition",
            "de-DE": "Neuer Fensterrahmen",
            "it-IT": "Nuova finitura",
            "pt-BR": "Novo acabamento",
            "id-ID": "Tampilan jendela baru",
            "ja-JP": "ウィンドウの新しい仕上げ",
            "ko-KR": "새로운 창 디자인",
            "hi-IN": "विंडो का नया रूप"
          },
          "desc": {
            "en-US": "The title bar and sidebar form one frame, and the chat sits in it as a card.",
            "es-ES": "La barra de título y la lateral forman un marco, y el chat va dentro como tarjeta.",
            "fr-FR": "La barre de titre et la barre latérale forment un cadre, le chat y est une carte.",
            "de-DE": "Titel- und Seitenleiste bilden einen Rahmen, der Chat sitzt darin als Karte.",
            "it-IT": "Barra del titolo e laterale formano una cornice, e la chat vi sta come scheda.",
            "pt-BR": "A barra de título e a lateral formam uma moldura, e o chat fica nela como cartão.",
            "id-ID": "Bilah judul dan sidebar jadi satu bingkai, dan chat ada di dalamnya sebagai kartu.",
            "ja-JP": "タイトルバーとサイドバーがひとつの枠になり、チャットはその中のカードになります。",
            "ko-KR": "제목 표시줄과 사이드바가 하나의 틀이 되고, 채팅은 그 안의 카드가 됩니다.",
            "hi-IN": "टाइटल बार और साइडबार एक फ़्रेम बनते हैं, और चैट उसमें कार्ड की तरह रहती है।"
          },
          "scene": { "kind": "icon", "icon": "palette" }
        },
        {
          "title": {
            "en-US": "Rests when you step away",
            "es-ES": "Descansa si no la usas",
            "fr-FR": "Au repos sans vous",
            "de-DE": "Ruht ohne Nutzung",
            "it-IT": "Riposa se non la usi",
            "pt-BR": "Descansa sem uso",
            "id-ID": "Istirahat saat ditinggal",
            "ja-JP": "使わないときは休止",
            "ko-KR": "안 쓸 때는 휴식",
            "hi-IN": "खाली होने पर आराम"
          },
          "desc": {
            "en-US": "A minute unused, the theme and mascot rest; idle helpers close to free memory.",
            "es-ES": "Tras un minuto sin uso, el tema y la mascota descansan, y se cierra lo inactivo.",
            "fr-FR": "Après une minute sans usage, thème et mascotte se reposent, l'inutile se ferme.",
            "de-DE": "Nach einer Minute ruhen Thema und Maskottchen, Ungenutztes wird geschlossen.",
            "it-IT": "Dopo un minuto senza uso, tema e mascotte riposano e si chiude ciò che è inattivo.",
            "pt-BR": "Após um minuto sem uso, tema e mascote descansam, e o que está ocioso fecha.",
            "id-ID": "Semenit tak dipakai, tema dan maskot istirahat, dan yang menganggur ditutup.",
            "ja-JP": "1分使わないとテーマとマスコットが休み、使っていない補助プロセスは閉じます。",
            "ko-KR": "1분간 쓰지 않으면 테마와 마스코트가 쉬고, 유휴 도우미는 닫힙니다.",
            "hi-IN": "एक मिनट खाली रहे तो थीम और मैस्कॉट रुकते हैं, बेकार प्रक्रियाएँ बंद होती हैं।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "sleep",
                "label": {
                  "en-US": "Resting",
                  "es-ES": "Descansando",
                  "fr-FR": "Au repos",
                  "de-DE": "Ruht",
                  "it-IT": "A riposo",
                  "pt-BR": "Descansando",
                  "id-ID": "Istirahat",
                  "ja-JP": "休止中",
                  "ko-KR": "휴식 중",
                  "hi-IN": "आराम में"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "A lighter terminal",
            "es-ES": "Terminal más ligera",
            "fr-FR": "Terminal plus léger",
            "de-DE": "Leichteres Terminal",
            "it-IT": "Terminale più leggero",
            "pt-BR": "Terminal mais leve",
            "id-ID": "Terminal lebih ringan",
            "ja-JP": "軽くなったターミナル",
            "ko-KR": "더 가벼운 터미널",
            "hi-IN": "हल्का टर्मिनल"
          },
          "desc": {
            "en-US": "It draws with the GPU: heavy output is about three times lighter on the window.",
            "es-ES": "Se dibuja con la GPU: la salida pesada cuesta unas tres veces menos a la ventana.",
            "fr-FR": "Dessiné par le GPU : une sortie lourde pèse environ trois fois moins.",
            "de-DE": "Mit der GPU gezeichnet: viel Ausgabe belastet das Fenster etwa dreimal weniger.",
            "it-IT": "Disegnato con la GPU: l'output pesante pesa circa tre volte meno sulla finestra.",
            "pt-BR": "Desenhado pela GPU: saídas grandes pesam cerca de três vezes menos na janela.",
            "id-ID": "Digambar dengan GPU: keluaran berat kira-kira tiga kali lebih ringan.",
            "ja-JP": "GPU で描画するため、大量の出力でもウィンドウの負担が約3分の1です。",
            "ko-KR": "GPU로 그려서, 많은 출력도 창 부담이 약 3분의 1로 줄었습니다.",
            "hi-IN": "अब GPU से बनता है: भारी आउटपुट विंडो पर लगभग तीन गुना हल्का है।"
          },
          "scene": {
            "kind": "terminal",
            "lines": [
              { "kind": "cmd", "text": "cargo build --release" },
              { "kind": "out", "text": "Compiling nyxs v0.9.10" },
              { "kind": "ok", "text": "50,000 lines, smooth" }
            ]
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "その他",
            "ko-KR": "그리고",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "Smaller changes in this version.",
            "es-ES": "Cambios más pequeños de esta versión.",
            "fr-FR": "Petits changements de cette version.",
            "de-DE": "Kleinere Änderungen dieser Version.",
            "it-IT": "Modifiche minori di questa versione.",
            "pt-BR": "Mudanças menores desta versão.",
            "id-ID": "Perubahan kecil di versi ini.",
            "ja-JP": "このバージョンの細かな変更。",
            "ko-KR": "이번 버전의 작은 변경 사항.",
            "hi-IN": "इस संस्करण के छोटे बदलाव।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "improved",
                "text": {
                  "en-US": "A failed request is retried briefly and the chat says so.",
                  "es-ES": "Una petición fallida se reintenta poco y el chat lo avisa.",
                  "fr-FR": "Une requête échouée est vite relancée, et le chat le signale.",
                  "de-DE": "Fehlgeschlagene Anfragen werden kurz wiederholt, mit Hinweis.",
                  "it-IT": "Una richiesta fallita si ripete poco e la chat lo segnala.",
                  "pt-BR": "Um pedido que falha é repetido rápido e o chat avisa.",
                  "id-ID": "Permintaan gagal dicoba ulang singkat dan chat memberi tahu.",
                  "ja-JP": "失敗したリクエストは短く再試行され、チャットに表示されます。",
                  "ko-KR": "실패한 요청은 짧게 다시 시도되고 채팅에 표시됩니다.",
                  "hi-IN": "विफल अनुरोध थोड़ी देर दोबारा होता है और चैट बताती है।"
                }
              },
              {
                "tag": "fixed",
                "text": {
                  "en-US": "A website in the side panel follows its edge as you drag it.",
                  "es-ES": "Una web en el panel lateral sigue su borde al arrastrarlo.",
                  "fr-FR": "Un site du panneau latéral suit son bord quand vous le tirez.",
                  "de-DE": "Eine Website im Seitenfeld folgt beim Ziehen seinem Rand.",
                  "it-IT": "Un sito nel pannello laterale segue il bordo mentre trascini.",
                  "pt-BR": "Um site no painel lateral acompanha a borda ao arrastar.",
                  "id-ID": "Situs di panel samping mengikuti tepinya saat ditarik.",
                  "ja-JP": "サイドパネルのサイトがドラッグ中も端に追従します。",
                  "ko-KR": "사이드 패널의 사이트가 끌 때 가장자리를 따라갑니다.",
                  "hi-IN": "साइड पैनल की वेबसाइट खींचते समय किनारे के साथ चलती है।"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.9.9",
    "date": "December 16, 2026",
    "improved": [
      "Resizing the side panel with a website open in the browser is smooth: the page stays as a picture while you drag and settles when you let go.",
      "Minimized or in the tray with nothing running, Nyxs barely uses the CPU; turns and routines in progress keep running at full speed.",
      "The Files panel's search finds files anywhere in large projects, and matches loosely, like @ mentions.",
      "Rewriting a large file no longer freezes the window while its changes are counted, and the rewind preview counts them in the background.",
      "Exports, attachments, saved images and photos prepared for models without vision no longer freeze the window.",
      "Hidden windows (the quick prompt and computer use's frames) use less memory and stop drawing."
    ],
    "fixed": [
      "The Windows installer showed a generic icon instead of Nyxs' logo."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Smooth panel resizing",
            "es-ES": "Panel que se ajusta fluido",
            "fr-FR": "Panneau fluide",
            "de-DE": "Flüssiges Seitenfeld",
            "it-IT": "Pannello fluido",
            "pt-BR": "Painel fluido",
            "id-ID": "Panel lebih mulus",
            "ja-JP": "パネルの調整が滑らか",
            "ko-KR": "부드러운 패널 조절",
            "hi-IN": "पैनल का स्मूथ आकार"
          },
          "desc": {
            "en-US": "With a website open, the page stays a picture while you drag and settles on release.",
            "es-ES": "Con una web abierta, la página queda como imagen al arrastrar y se ajusta al soltar.",
            "fr-FR": "Avec un site ouvert, la page reste une image pendant le glissement puis s'ajuste.",
            "de-DE": "Mit offener Website bleibt die Seite beim Ziehen ein Bild und passt sich danach an.",
            "it-IT": "Con un sito aperto, la pagina resta un'immagine mentre trascini e si adatta dopo.",
            "pt-BR": "Com um site aberto, a página vira imagem ao arrastar e se ajusta ao soltar.",
            "id-ID": "Saat situs terbuka, halaman jadi gambar selama ditarik lalu menyesuaikan saat dilepas.",
            "ja-JP": "サイトを開いたままでも、ドラッグ中は画像になり、離すと合わせて表示します。",
            "ko-KR": "사이트를 연 채 끌면 페이지가 이미지로 멈췄다가 놓으면 맞춰집니다.",
            "hi-IN": "साइट खुली हो तो खींचते समय पेज तस्वीर रहता है और छोड़ने पर ठीक हो जाता है।"
          },
          "scene": { "kind": "icon", "icon": "panel" }
        },
        {
          "title": {
            "en-US": "Rests in the tray",
            "es-ES": "Descansa en la bandeja",
            "fr-FR": "Au repos en arrière-plan",
            "de-DE": "Ruhe im Infobereich",
            "it-IT": "A riposo nell'area notifiche",
            "pt-BR": "Descansa na bandeja",
            "id-ID": "Istirahat di tray",
            "ja-JP": "トレイで休止",
            "ko-KR": "트레이에서 휴식",
            "hi-IN": "ट्रे में आराम"
          },
          "desc": {
            "en-US": "Minimized with nothing running, Nyxs barely uses the CPU. Work in progress keeps going.",
            "es-ES": "Minimizada y sin nada en marcha, Nyxs apenas usa la CPU. Lo que trabaja sigue igual.",
            "fr-FR": "Réduite et sans tâche en cours, Nyxs n'use presque pas le CPU. Le travail continue.",
            "de-DE": "Minimiert und ohne laufende Arbeit braucht Nyxs kaum CPU. Laufendes geht weiter.",
            "it-IT": "Ridotta e senza lavori in corso, Nyxs usa poca CPU. Ciò che lavora continua.",
            "pt-BR": "Minimizado e sem nada rodando, o Nyxs quase não usa CPU. O que trabalha continua.",
            "id-ID": "Diperkecil dan diam, Nyxs nyaris tak memakai CPU. Tugas yang jalan tetap lanjut.",
            "ja-JP": "最小化して何も動いていないとき、Nyxs は CPU をほぼ使いません。作業中のものは続きます。",
            "ko-KR": "최소화하고 진행 중인 작업이 없으면 CPU를 거의 쓰지 않습니다. 작업은 계속됩니다.",
            "hi-IN": "छोटा करने पर और कुछ न चलने पर Nyxs लगभग CPU नहीं लेता। चल रहा काम जारी रहता है।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "sleep",
                "label": {
                  "en-US": "In the tray",
                  "es-ES": "En la bandeja",
                  "fr-FR": "En veille",
                  "de-DE": "Im Infobereich",
                  "it-IT": "In pausa",
                  "pt-BR": "Na bandeja",
                  "id-ID": "Di tray",
                  "ja-JP": "トレイで待機",
                  "ko-KR": "트레이에서 대기",
                  "hi-IN": "ट्रे में"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Find any file",
            "es-ES": "Encuentra cualquier archivo",
            "fr-FR": "Trouvez tout fichier",
            "de-DE": "Jede Datei finden",
            "it-IT": "Trova ogni file",
            "pt-BR": "Ache qualquer arquivo",
            "id-ID": "Temukan file apa pun",
            "ja-JP": "どのファイルも見つかる",
            "ko-KR": "어떤 파일이든 찾기",
            "hi-IN": "कोई भी फ़ाइल खोजें"
          },
          "desc": {
            "en-US": "The Files panel searches the whole project, however big, and matches loosely like @.",
            "es-ES": "El panel Archivos busca en todo el proyecto, por grande que sea, y de forma flexible.",
            "fr-FR": "Le panneau Fichiers cherche dans tout le projet, même très grand, de façon souple.",
            "de-DE": "Das Dateien-Feld sucht im ganzen Projekt, egal wie groß, und findet auch ungefähr.",
            "it-IT": "Il pannello File cerca in tutto il progetto, anche enorme, in modo flessibile.",
            "pt-BR": "O painel Arquivos busca no projeto inteiro, por maior que seja, de forma flexível.",
            "id-ID": "Panel File mencari di seluruh proyek, sebesar apa pun, dengan pencocokan longgar.",
            "ja-JP": "ファイルパネルは大きなプロジェクト全体をあいまい検索します。",
            "ko-KR": "파일 패널이 큰 프로젝트 전체를 유연하게 검색합니다.",
            "hi-IN": "फ़ाइलें पैनल पूरे प्रोजेक्ट में खोजता है, चाहे कितना भी बड़ा हो।"
          },
          "scene": { "kind": "icon", "icon": "search" }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "その他",
            "ko-KR": "그리고",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "Smaller changes in this version.",
            "es-ES": "Cambios más pequeños de esta versión.",
            "fr-FR": "Petits changements de cette version.",
            "de-DE": "Kleinere Änderungen dieser Version.",
            "it-IT": "Modifiche minori di questa versione.",
            "pt-BR": "Mudanças menores desta versão.",
            "id-ID": "Perubahan kecil di versi ini.",
            "ja-JP": "このバージョンの細かな変更。",
            "ko-KR": "이번 버전의 작은 변경 사항.",
            "hi-IN": "इस संस्करण के छोटे बदलाव।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "improved",
                "text": {
                  "en-US": "Rewriting a large file no longer freezes the window.",
                  "es-ES": "Reescribir un archivo grande ya no congela la ventana.",
                  "fr-FR": "Réécrire un gros fichier ne fige plus la fenêtre.",
                  "de-DE": "Große Dateien neu schreiben friert das Fenster nicht mehr ein.",
                  "it-IT": "Riscrivere un file grande non blocca più la finestra.",
                  "pt-BR": "Reescrever um arquivo grande não congela mais a janela.",
                  "id-ID": "Menulis ulang file besar tak lagi membekukan jendela.",
                  "ja-JP": "大きなファイルの書き換えでも固まりません。",
                  "ko-KR": "큰 파일을 다시 써도 창이 멈추지 않습니다.",
                  "hi-IN": "बड़ी फ़ाइल फिर से लिखने पर विंडो अब नहीं अटकती।"
                }
              },
              {
                "tag": "fixed",
                "text": {
                  "en-US": "The Windows installer shows Nyxs' logo.",
                  "es-ES": "El instalador de Windows muestra el logo de Nyxs.",
                  "fr-FR": "L'installateur Windows affiche le logo de Nyxs.",
                  "de-DE": "Der Windows-Installer zeigt das Nyxs-Logo.",
                  "it-IT": "L'installer di Windows mostra il logo di Nyxs.",
                  "pt-BR": "O instalador do Windows mostra o logo do Nyxs.",
                  "id-ID": "Penginstal Windows menampilkan logo Nyxs.",
                  "ja-JP": "Windows インストーラーに Nyxs のロゴが表示されます。",
                  "ko-KR": "Windows 설치 프로그램에 Nyxs 로고가 표시됩니다.",
                  "hi-IN": "Windows इंस्टॉलर में Nyxs का लोगो दिखता है।"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.9.8",
    "date": "December 16, 2026",
    "added": [
      "Nyxs is available for Linux again: an AppImage that updates itself, and a .deb package.",
      "A turn can now run up to 250 steps, so long tasks finish instead of stopping halfway."
    ],
    "improved": [
      "Nyxs opens about a third faster: it shows the window without waiting for the server or for the agents' model lists.",
      "Animated themes no longer freeze the window for up to a second when you open an artifact or come back from another page.",
      "Saving and listing sessions sends a small fraction of the data it did, so long sessions stay smooth while a reply is written.",
      "The video editor no longer re-reads the timeline every time a render or a build writes files in the project.",
      "Browser screenshots, 3D models and chat images reach the window as compact bytes, and screenshots are made much smaller before the agent sees them.",
      "The git bar, PR badges, settings checks and the mascot rest while Nyxs is behind other windows."
    ],
    "fixed": [
      "When the window's page crashed it stayed blank until you restarted Nyxs; it now comes back by itself.",
      "Showing a notification could freeze the window for over a second on a busy PC.",
      "A tool call some models wrote as text instead of making it is asked for again, and the text stays out of the history.",
      "Animated themes showed a seam between the sidebar's glass and the title bar's.",
      "Sounds could stop playing after the system closed their audio."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Opens faster",
            "es-ES": "Abre más rápido",
            "fr-FR": "S'ouvre plus vite",
            "de-DE": "Startet schneller",
            "it-IT": "Si apre prima",
            "pt-BR": "Abre mais rápido",
            "id-ID": "Buka lebih cepat",
            "ja-JP": "起動が速く",
            "ko-KR": "더 빨리 열려요",
            "hi-IN": "तेज़ी से खुलता है"
          },
          "desc": {
            "en-US": "Nyxs shows the window without waiting for the server or the agents' models.",
            "es-ES": "Nyxs muestra la ventana sin esperar al servidor ni a los modelos de los agentes.",
            "fr-FR": "Nyxs affiche la fenêtre sans attendre le serveur ni les modèles des agents.",
            "de-DE": "Nyxs zeigt das Fenster, ohne auf Server oder Agent-Modelle zu warten.",
            "it-IT": "Nyxs mostra la finestra senza aspettare il server o i modelli degli agenti.",
            "pt-BR": "O Nyxs mostra a janela sem esperar o servidor nem os modelos dos agentes.",
            "id-ID": "Nyxs menampilkan jendela tanpa menunggu server atau model agen.",
            "ja-JP": "サーバーやエージェントのモデルを待たずにウィンドウを表示します。",
            "ko-KR": "서버나 에이전트 모델을 기다리지 않고 창을 띄웁니다.",
            "hi-IN": "Nyxs अब सर्वर या एजेंट मॉडल का इंतज़ार किए बिना खुलता है।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "code",
                "label": {
                  "en-US": "Opening…",
                  "es-ES": "Abriendo…",
                  "fr-FR": "Ouverture…",
                  "de-DE": "Startet…",
                  "it-IT": "Apertura…",
                  "pt-BR": "Abrindo…",
                  "id-ID": "Membuka…",
                  "ja-JP": "起動中…",
                  "ko-KR": "여는 중…",
                  "hi-IN": "खुल रहा है…"
                }
              },
              {
                "pose": "celebrate",
                "label": {
                  "en-US": "Ready",
                  "es-ES": "Listo",
                  "fr-FR": "Prêt",
                  "de-DE": "Bereit",
                  "it-IT": "Pronto",
                  "pt-BR": "Pronto",
                  "id-ID": "Siap",
                  "ja-JP": "準備完了",
                  "ko-KR": "준비 완료",
                  "hi-IN": "तैयार"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Smooth animated themes",
            "es-ES": "Temas animados fluidos",
            "fr-FR": "Thèmes animés fluides",
            "de-DE": "Flüssige Themes",
            "it-IT": "Temi animati fluidi",
            "pt-BR": "Temas animados fluidos",
            "id-ID": "Tema animasi mulus",
            "ja-JP": "滑らかなアニメテーマ",
            "ko-KR": "부드러운 움직이는 테마",
            "hi-IN": "स्मूथ एनिमेटेड थीम"
          },
          "desc": {
            "en-US": "Opening an artifact or another page no longer freezes the window for a second.",
            "es-ES": "Abrir un artefacto u otra página ya no congela la ventana durante un segundo.",
            "fr-FR": "Ouvrir un artefact ou une autre page ne fige plus la fenêtre une seconde.",
            "de-DE": "Ein Artefakt oder eine andere Seite öffnen friert das Fenster nicht mehr ein.",
            "it-IT": "Aprire un artefatto o un'altra pagina non blocca più la finestra per un secondo.",
            "pt-BR": "Abrir um artefato ou outra página não congela mais a janela por um segundo.",
            "id-ID": "Membuka artefak atau halaman lain tak lagi membekukan jendela sedetik.",
            "ja-JP": "アーティファクトや別のページを開いても、ウィンドウが固まりません。",
            "ko-KR": "아티팩트나 다른 페이지를 열어도 창이 멈추지 않습니다.",
            "hi-IN": "आर्टिफ़ैक्ट या दूसरा पेज खोलने पर विंडो अब नहीं अटकती।"
          },
          "scene": { "kind": "icon", "icon": "palette" }
        },
        {
          "title": {
            "en-US": "Lighter long sessions",
            "es-ES": "Sesiones largas ligeras",
            "fr-FR": "Longues sessions légères",
            "de-DE": "Lange Sitzungen flüssig",
            "it-IT": "Sessioni lunghe leggere",
            "pt-BR": "Sessões longas leves",
            "id-ID": "Sesi panjang lebih ringan",
            "ja-JP": "長いセッションも軽快",
            "ko-KR": "긴 세션도 가볍게",
            "hi-IN": "लंबे सेशन भी हल्के"
          },
          "desc": {
            "en-US": "Saving while a reply is written sends a fraction of the data it did.",
            "es-ES": "Guardar mientras se escribe una respuesta envía una fracción de los datos.",
            "fr-FR": "L'enregistrement pendant une réponse envoie une fraction des données.",
            "de-DE": "Speichern während einer Antwort sendet nur einen Bruchteil der Daten.",
            "it-IT": "Salvare durante una risposta invia una frazione dei dati di prima.",
            "pt-BR": "Salvar enquanto a resposta é escrita envia uma fração dos dados.",
            "id-ID": "Menyimpan saat balasan ditulis kini mengirim sebagian kecil data.",
            "ja-JP": "返信中の保存で送るデータがごくわずかになりました。",
            "ko-KR": "답변 중 저장할 때 보내는 데이터가 크게 줄었습니다.",
            "hi-IN": "जवाब लिखते समय सेव करना अब बहुत कम डेटा भेजता है।"
          },
          "scene": { "kind": "icon", "icon": "gauge" }
        },
        {
          "title": {
            "en-US": "Back after a crash",
            "es-ES": "Vuelve tras un fallo",
            "fr-FR": "Revient après un crash",
            "de-DE": "Zurück nach Absturz",
            "it-IT": "Torna dopo un crash",
            "pt-BR": "Volta após uma falha",
            "id-ID": "Kembali setelah crash",
            "ja-JP": "クラッシュから復帰",
            "ko-KR": "충돌 후 자동 복구",
            "hi-IN": "क्रैश के बाद वापसी"
          },
          "desc": {
            "en-US": "If the window's page crashes, it reloads by itself instead of staying blank.",
            "es-ES": "Si la página de la ventana falla, se recarga sola en vez de quedarse en blanco.",
            "fr-FR": "Si la page de la fenêtre plante, elle se recharge au lieu de rester vide.",
            "de-DE": "Stürzt die Seite des Fensters ab, lädt sie neu, statt leer zu bleiben.",
            "it-IT": "Se la pagina della finestra si blocca, si ricarica invece di restare vuota.",
            "pt-BR": "Se a página da janela falhar, ela recarrega sozinha em vez de ficar em branco.",
            "id-ID": "Jika halaman jendela crash, ia memuat ulang sendiri, tidak lagi kosong.",
            "ja-JP": "ウィンドウのページが落ちても、空白のままにせず自動で再読み込みします。",
            "ko-KR": "창 페이지가 멈추면 빈 화면 대신 스스로 다시 불러옵니다.",
            "hi-IN": "विंडो का पेज क्रैश हो तो वह खाली रहने के बजाय खुद रीलोड होता है।"
          },
          "scene": { "kind": "icon", "icon": "refresh" }
        },
        {
          "title": {
            "en-US": "Back on Linux",
            "es-ES": "De vuelta en Linux",
            "fr-FR": "De retour sur Linux",
            "de-DE": "Wieder für Linux",
            "it-IT": "Di nuovo su Linux",
            "pt-BR": "De volta ao Linux",
            "id-ID": "Kembali di Linux",
            "ja-JP": "Linux 版が復活",
            "ko-KR": "Linux 버전 복귀",
            "hi-IN": "Linux पर वापस"
          },
          "desc": {
            "en-US": "An AppImage that updates itself, and a .deb package for Debian and Ubuntu.",
            "es-ES": "Un AppImage que se actualiza solo y un paquete .deb para Debian y Ubuntu.",
            "fr-FR": "Un AppImage qui se met à jour seul et un paquet .deb pour Debian et Ubuntu.",
            "de-DE": "Ein AppImage, das sich selbst aktualisiert, und ein .deb für Debian und Ubuntu.",
            "it-IT": "Un AppImage che si aggiorna da solo e un pacchetto .deb per Debian e Ubuntu.",
            "pt-BR": "Um AppImage que se atualiza sozinho e um pacote .deb para Debian e Ubuntu.",
            "id-ID": "AppImage yang memperbarui diri sendiri, dan paket .deb untuk Debian dan Ubuntu.",
            "ja-JP": "自動で更新される AppImage と、Debian・Ubuntu 向けの .deb パッケージ。",
            "ko-KR": "스스로 업데이트되는 AppImage와 Debian·Ubuntu용 .deb 패키지.",
            "hi-IN": "खुद अपडेट होने वाला AppImage, और Debian व Ubuntu के लिए .deb पैकेज।"
          },
          "scene": {
            "kind": "terminal",
            "lines": [
              { "kind": "cmd", "text": "chmod +x Nyxs.AppImage" },
              { "kind": "cmd", "text": "./Nyxs.AppImage" },
              { "kind": "ok", "text": "Nyxs 0.9.8 is running" }
            ]
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "その他",
            "ko-KR": "그리고",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "Smaller changes in this version.",
            "es-ES": "Cambios más pequeños de esta versión.",
            "fr-FR": "Petits changements de cette version.",
            "de-DE": "Kleinere Änderungen dieser Version.",
            "it-IT": "Modifiche minori di questa versione.",
            "pt-BR": "Mudanças menores desta versão.",
            "id-ID": "Perubahan kecil di versi ini.",
            "ja-JP": "このバージョンの細かな変更。",
            "ko-KR": "이번 버전의 작은 변경 사항.",
            "hi-IN": "इस संस्करण के छोटे बदलाव।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "new",
                "text": {
                  "en-US": "A turn can run up to 250 steps to finish long tasks.",
                  "es-ES": "Un turno puede dar hasta 250 pasos para acabar tareas largas.",
                  "fr-FR": "Un tour peut aller jusqu'à 250 étapes pour les tâches longues.",
                  "de-DE": "Ein Zug darf bis zu 250 Schritte für lange Aufgaben nutzen.",
                  "it-IT": "Un turno può fare fino a 250 passi per i compiti lunghi.",
                  "pt-BR": "Um turno pode dar até 250 passos para terminar tarefas longas.",
                  "id-ID": "Satu giliran bisa sampai 250 langkah untuk tugas panjang.",
                  "ja-JP": "1ターン最大250ステップで長い作業も完了。",
                  "ko-KR": "한 턴에 최대 250단계까지 실행해 긴 작업을 끝냅니다.",
                  "hi-IN": "एक टर्न अब 250 स्टेप तक चल सकता है।"
                }
              },
              {
                "tag": "improved",
                "text": {
                  "en-US": "The video editor ignores files a render writes.",
                  "es-ES": "El editor de vídeo ignora los archivos que escribe un render.",
                  "fr-FR": "L'éditeur vidéo ignore les fichiers écrits par un rendu.",
                  "de-DE": "Der Video-Editor ignoriert Dateien eines Renders.",
                  "it-IT": "L'editor video ignora i file scritti da un render.",
                  "pt-BR": "O editor de vídeo ignora arquivos que um render escreve.",
                  "id-ID": "Editor video mengabaikan file yang ditulis render.",
                  "ja-JP": "動画エディターはレンダーが書くファイルを無視します。",
                  "ko-KR": "비디오 편집기는 렌더가 쓰는 파일을 무시합니다.",
                  "hi-IN": "वीडियो एडिटर रेंडर की लिखी फ़ाइलों को अनदेखा करता है।"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.9.7",
    "date": "December 16, 2026",
    "added": [
      "A Tab button in the empty message box takes the suggested next prompt with a click."
    ],
    "improved": [
      "The Changes view opens much faster with thousands of changed files on Windows.",
      "A turn that reaches its step limit still ends with its wrap-up card, so you can continue from it.",
      "A background sub-agent's report says it comes from a sub-agent, not from a background command.",
      "When the agent can't reach a file outside the project, it tells you to add its folder with + → Add folder."
    ],
    "fixed": [
      "Claude Code could stop starting after an update was interrupted; Nyxs now restores it and waits for idle sessions before updating.",
      "Casual messages in Indonesian got replies in Spanish."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Take the suggestion",
            "es-ES": "Acepta la sugerencia",
            "fr-FR": "Prenez la suggestion",
            "de-DE": "Vorschlag übernehmen",
            "it-IT": "Usa il suggerimento",
            "pt-BR": "Use a sugestão",
            "id-ID": "Pakai saran",
            "ja-JP": "提案を使う",
            "ko-KR": "제안 사용하기",
            "hi-IN": "सुझाव अपनाएँ"
          },
          "desc": {
            "en-US": "A Tab button in the empty box writes the suggested next prompt with a click.",
            "es-ES": "Un botón Tab en el cuadro vacío escribe el siguiente prompt sugerido con un clic.",
            "fr-FR": "Un bouton Tab dans la zone vide écrit le prompt suggéré en un clic.",
            "de-DE": "Ein Tab-Knopf im leeren Feld schreibt den vorgeschlagenen Prompt per Klick.",
            "it-IT": "Un pulsante Tab nel campo vuoto scrive il prompt suggerito con un clic.",
            "pt-BR": "Um botão Tab na caixa vazia escreve o prompt sugerido com um clique.",
            "id-ID": "Tombol Tab di kotak kosong menulis prompt yang disarankan dengan satu klik.",
            "ja-JP": "空の入力欄の Tab ボタンで、提案された次のプロンプトを入力できます。",
            "ko-KR": "빈 입력창의 Tab 버튼으로 제안된 프롬프트를 한 번에 입력합니다.",
            "hi-IN": "खाली बॉक्स का Tab बटन सुझाया गया अगला प्रॉम्प्ट एक क्लिक में लिखता है।"
          },
          "scene": { "kind": "icon", "icon": "keyboard" }
        },
        {
          "title": {
            "en-US": "Claude Code starts again",
            "es-ES": "Claude Code arranca",
            "fr-FR": "Claude Code redémarre",
            "de-DE": "Claude Code startet",
            "it-IT": "Claude Code riparte",
            "pt-BR": "Claude Code volta",
            "id-ID": "Claude Code jalan lagi",
            "ja-JP": "Claude Code が起動",
            "ko-KR": "Claude Code 다시 실행",
            "hi-IN": "Claude Code फिर चालू"
          },
          "desc": {
            "en-US": "An interrupted update no longer leaves it unable to start: Nyxs restores it.",
            "es-ES": "Una actualización interrumpida ya no impide que arranque: Nyxs lo restaura.",
            "fr-FR": "Une mise à jour interrompue ne l'empêche plus de démarrer : Nyxs le répare.",
            "de-DE": "Ein abgebrochenes Update verhindert den Start nicht mehr: Nyxs repariert es.",
            "it-IT": "Un aggiornamento interrotto non ne blocca più l'avvio: Nyxs lo ripristina.",
            "pt-BR": "Uma atualização interrompida não impede mais o início: o Nyxs o restaura.",
            "id-ID": "Pembaruan yang terputus tak lagi membuatnya gagal jalan: Nyxs memulihkannya.",
            "ja-JP": "中断した更新で起動できなくなっても、Nyxs が復元します。",
            "ko-KR": "중단된 업데이트로 실행이 막혀도 Nyxs가 복구합니다.",
            "hi-IN": "अधूरा अपडेट अब इसे रोकता नहीं: Nyxs इसे ठीक कर देता है।"
          },
          "scene": {
            "kind": "terminal",
            "lines": [
              { "kind": "cmd", "text": "claude --version" },
              { "kind": "ok", "text": "2.1.348 (Claude Code)" }
            ]
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "その他",
            "ko-KR": "그리고",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "Smaller changes in this version.",
            "es-ES": "Cambios más pequeños de esta versión.",
            "fr-FR": "Petits changements de cette version.",
            "de-DE": "Kleinere Änderungen dieser Version.",
            "it-IT": "Modifiche minori di questa versione.",
            "pt-BR": "Mudanças menores desta versão.",
            "id-ID": "Perubahan kecil di versi ini.",
            "ja-JP": "このバージョンの細かな変更。",
            "ko-KR": "이번 버전의 작은 변경 사항.",
            "hi-IN": "इस संस्करण के छोटे बदलाव।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "improved",
                "text": {
                  "en-US": "Changes opens much faster with thousands of files.",
                  "es-ES": "Cambios abre mucho más rápido con miles de archivos.",
                  "fr-FR": "Modifications s'ouvre bien plus vite avec beaucoup de fichiers.",
                  "de-DE": "Änderungen öffnet mit tausenden Dateien viel schneller.",
                  "it-IT": "Modifiche si apre molto più in fretta con migliaia di file.",
                  "pt-BR": "Alterações abre bem mais rápido com milhares de arquivos.",
                  "id-ID": "Perubahan terbuka jauh lebih cepat dengan ribuan file.",
                  "ja-JP": "大量のファイルでも変更ビューがすぐ開きます。",
                  "ko-KR": "파일이 많아도 변경 사항이 훨씬 빨리 열립니다.",
                  "hi-IN": "हज़ारों फ़ाइलों के साथ भी बदलाव जल्दी खुलते हैं।"
                }
              },
              {
                "tag": "improved",
                "text": {
                  "en-US": "A turn at its step limit still ends with its card.",
                  "es-ES": "Un turno que llega al límite de pasos acaba con su tarjeta.",
                  "fr-FR": "Un tour arrivé à sa limite d'étapes finit avec sa carte.",
                  "de-DE": "Ein Zug am Schrittlimit endet trotzdem mit seiner Karte.",
                  "it-IT": "Un turno al limite di passi finisce comunque con la sua scheda.",
                  "pt-BR": "Um turno no limite de passos ainda termina com seu cartão.",
                  "id-ID": "Giliran di batas langkah tetap berakhir dengan kartunya.",
                  "ja-JP": "ステップ上限に達したターンもカードで終わります。",
                  "ko-KR": "단계 한도에 닿은 턴도 카드로 끝납니다.",
                  "hi-IN": "स्टेप सीमा पर पहुँचा टर्न भी अपने कार्ड के साथ ख़त्म होता है।"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.9.6",
    "date": "December 15, 2026",
    "added": [
      "Write while sub-agents are working: they go on in the background, the agent reads your message at once, and each report comes to the chat when it ends. Works with Nyxs' own models and Claude Code.",
      "Send feedback takes up to five screenshots: drop them anywhere on the form, paste them or pick several files. It no longer asks for steps to reproduce, and Performance replaces Account & billing.",
      "An open PR's number shows in the git bar and next to the session that opened it in the sidebar."
    ],
    "improved": [
      "The Codex CLI keeps itself up to date, so new GPT models show up in Providers without reinstalling it.",
      "Models look in the project's code index before searching file by file, so they find code sooner.",
      "Session titles no longer end on a cut-off word like \"of\" or \"without\"."
    ],
    "fixed": [
      "The account row said Max for an Ultra plan.",
      "In a narrow sidebar, the plan usage panel was cut off on the left."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Sub-agents keep going",
            "es-ES": "Los subagentes siguen",
            "fr-FR": "Sous-agents en fond",
            "de-DE": "Subagenten arbeiten",
            "it-IT": "I subagenti continuano",
            "pt-BR": "Subagentes continuam",
            "id-ID": "Subagen tetap jalan",
            "ja-JP": "サブエージェントは継続",
            "ko-KR": "하위 에이전트 계속 작업",
            "hi-IN": "सब-एजेंट चलते रहते हैं"
          },
          "desc": {
            "en-US": "Write while they work: they go on in the background and their reports come to the chat.",
            "es-ES": "Escribe mientras trabajan: siguen en segundo plano y sus informes llegan al chat.",
            "fr-FR": "Écrivez pendant qu'ils travaillent : ils continuent et leurs rapports arrivent au chat.",
            "de-DE": "Schreib, während sie arbeiten: Sie laufen weiter, ihre Berichte kommen in den Chat.",
            "it-IT": "Scrivi mentre lavorano: continuano in background e i report arrivano in chat.",
            "pt-BR": "Escreva enquanto trabalham: eles seguem em segundo plano e os relatórios chegam ao chat.",
            "id-ID": "Tulis saat mereka bekerja: tetap jalan di latar dan laporannya masuk ke chat.",
            "ja-JP": "作業中でも書き込めます。裏で続き、報告はチャットに届きます。",
            "ko-KR": "작업 중에도 입력하세요. 뒤에서 계속되고 보고가 채팅에 도착합니다.",
            "hi-IN": "काम के दौरान लिखें: वे पीछे चलते रहते हैं, रिपोर्ट चैट में आती है।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "code",
                "label": {
                  "en-US": "3 agents at work",
                  "es-ES": "3 agentes activos",
                  "fr-FR": "3 agents actifs",
                  "de-DE": "3 Agenten aktiv",
                  "it-IT": "3 agenti attivi",
                  "pt-BR": "3 agentes ativos",
                  "id-ID": "3 agen bekerja",
                  "ja-JP": "3体が作業中",
                  "ko-KR": "3개 작업 중",
                  "hi-IN": "3 एजेंट काम पर"
                }
              },
              {
                "pose": "celebrate",
                "label": {
                  "en-US": "Answering you",
                  "es-ES": "Respondiéndote",
                  "fr-FR": "Je te réponds",
                  "de-DE": "Antwortet dir",
                  "it-IT": "Ti rispondo",
                  "pt-BR": "Respondendo",
                  "id-ID": "Membalasmu",
                  "ja-JP": "返信中",
                  "ko-KR": "답장 중",
                  "hi-IN": "जवाब दे रहा"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Screenshots in feedback",
            "es-ES": "Capturas en comentarios",
            "fr-FR": "Captures dans vos avis",
            "de-DE": "Screenshots im Feedback",
            "it-IT": "Screenshot nei feedback",
            "pt-BR": "Capturas no feedback",
            "id-ID": "Masukan dengan gambar",
            "ja-JP": "フィードバックに画像",
            "ko-KR": "피드백에 스크린샷",
            "hi-IN": "फ़ीडबैक में स्क्रीनशॉट"
          },
          "desc": {
            "en-US": "Drop or paste up to five screenshots. No more steps to reproduce to fill in.",
            "es-ES": "Suelta o pega hasta cinco capturas. Ya no hay que escribir pasos para reproducir.",
            "fr-FR": "Déposez ou collez jusqu'à cinq captures. Plus besoin d'étapes pour reproduire.",
            "de-DE": "Bis zu fünf Screenshots ablegen oder einfügen. Keine Reproduktionsschritte mehr.",
            "it-IT": "Trascina o incolla fino a cinque screenshot. Niente più passi per riprodurre.",
            "pt-BR": "Solte ou cole até cinco capturas. Sem precisar escrever passos para reproduzir.",
            "id-ID": "Lepas atau tempel hingga lima tangkapan layar. Tak perlu lagi langkah reproduksi.",
            "ja-JP": "スクリーンショットを5枚までドロップ・貼り付け。再現手順の入力は不要に。",
            "ko-KR": "스크린샷을 5장까지 끌어 놓거나 붙여 넣기. 재현 단계 입력은 이제 없습니다.",
            "hi-IN": "पाँच स्क्रीनशॉट तक छोड़ें या पेस्ट करें। अब दोहराने के चरण नहीं लिखने।"
          },
          "scene": {
            "kind": "reply",
            "quote": {
              "en-US": "The app froze on this screen",
              "es-ES": "La app se congeló aquí",
              "fr-FR": "L'app a gelé sur cet écran",
              "de-DE": "Die App hing hier fest",
              "it-IT": "L'app si è bloccata qui",
              "pt-BR": "O app travou nesta tela",
              "id-ID": "Aplikasi macet di layar ini",
              "ja-JP": "この画面で固まった",
              "ko-KR": "이 화면에서 멈췄어요",
              "hi-IN": "ऐप यहाँ अटक गया"
            },
            "attach": [
              { "icon": "image", "label": "bug.png" },
              { "icon": "image", "label": "lag.png" }
            ]
          }
        },
        {
          "title": {
            "en-US": "See the PR's number",
            "es-ES": "El número de tu PR",
            "fr-FR": "Le numéro de votre PR",
            "de-DE": "Die Nummer deines PR",
            "it-IT": "Il numero della PR",
            "pt-BR": "O número do seu PR",
            "id-ID": "Nomor PR terlihat",
            "ja-JP": "PR番号を表示",
            "ko-KR": "PR 번호 표시",
            "hi-IN": "PR नंबर दिखता है"
          },
          "desc": {
            "en-US": "The git bar and the session list show #482, so you find the session that opened it.",
            "es-ES": "La barra de git y la lista de sesiones muestran el #482: sabrás qué sesión lo abrió.",
            "fr-FR": "La barre git et la liste des sessions affichent #482 : retrouvez la session d'origine.",
            "de-DE": "Git-Leiste und Sitzungsliste zeigen #482: So findest du die Sitzung, die ihn öffnete.",
            "it-IT": "La barra git e l'elenco sessioni mostrano #482: trovi la sessione che l'ha aperta.",
            "pt-BR": "A barra do git e a lista de sessões mostram #482: ache a sessão que o abriu.",
            "id-ID": "Bilah git dan daftar sesi menampilkan #482, jadi sesi pembukanya mudah ditemukan.",
            "ja-JP": "gitバーとセッション一覧に#482を表示。開いたセッションがすぐ分かります。",
            "ko-KR": "git 바와 세션 목록에 #482가 표시되어 연 세션을 바로 찾습니다.",
            "hi-IN": "git बार और सत्र सूची #482 दिखाते हैं, ताकि खोलने वाला सत्र मिल जाए।"
          },
          "scene": { "kind": "icon", "icon": "git" }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "その他",
            "ko-KR": "그리고",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "Smaller changes in this version.",
            "es-ES": "Cambios más pequeños de esta versión.",
            "fr-FR": "Petits changements de cette version.",
            "de-DE": "Kleinere Änderungen dieser Version.",
            "it-IT": "Modifiche minori di questa versione.",
            "pt-BR": "Mudanças menores desta versão.",
            "id-ID": "Perubahan kecil di versi ini.",
            "ja-JP": "このバージョンの細かな変更。",
            "ko-KR": "이번 버전의 작은 변경 사항.",
            "hi-IN": "इस संस्करण के छोटे बदलाव।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "improved",
                "text": {
                  "en-US": "Codex CLI updates itself, so new GPT models show up.",
                  "es-ES": "Codex CLI se actualiza solo y aparecen los GPT nuevos.",
                  "fr-FR": "Codex CLI se met à jour seul : les nouveaux GPT arrivent.",
                  "de-DE": "Codex CLI aktualisiert sich selbst, neue GPTs erscheinen.",
                  "it-IT": "Codex CLI si aggiorna da solo: arrivano i nuovi GPT.",
                  "pt-BR": "O Codex CLI se atualiza sozinho e os novos GPT aparecem.",
                  "id-ID": "Codex CLI memperbarui diri, model GPT baru muncul.",
                  "ja-JP": "Codex CLIが自動更新され、新しいGPTが出ます。",
                  "ko-KR": "Codex CLI가 자동 업데이트되어 새 GPT가 보입니다.",
                  "hi-IN": "Codex CLI खुद अपडेट होता है, नए GPT दिखते हैं।"
                }
              },
              {
                "tag": "improved",
                "text": {
                  "en-US": "Models check the code index first and find code sooner.",
                  "es-ES": "Los modelos usan antes el índice y encuentran código antes.",
                  "fr-FR": "Les modèles consultent l'index d'abord et trouvent plus vite.",
                  "de-DE": "Modelle nutzen zuerst den Index und finden Code schneller.",
                  "it-IT": "I modelli usano prima l'indice e trovano il codice prima.",
                  "pt-BR": "Os modelos usam primeiro o índice e acham código mais rápido.",
                  "id-ID": "Model memakai indeks dulu dan lebih cepat menemukan kode.",
                  "ja-JP": "モデルが先にコード索引を使い、素早く見つけます。",
                  "ko-KR": "모델이 코드 색인을 먼저 써서 더 빨리 찾습니다.",
                  "hi-IN": "मॉडल पहले कोड इंडेक्स देखते हैं, कोड जल्दी मिलता है।"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.9.5",
    "date": "December 15, 2026",
    "added": [
      "Drag a file or folder from the Files panel onto the chat to mention it.",
      "Your plan's usage limits now sit next to your account in the sidebar: a ring shows how much of the most used limit is gone, and a click lists every limit with when it resets. The account row also shows your plan's name."
    ],
    "improved": [
      "File mentions in the message box show as linked pieces that select and delete as a whole.",
      "Index now in Settings starts at once, even while sessions are answering, and says it's indexing from the first moment.",
      "The first page of the built-in browser opens without holding up the app: its cookie profile loads while the dev server starts.",
      "The context panel opens on its last reading while a fresh one loads.",
      "Status labels, the summary and next steps, and the recap when you come back are now off by default; turn them on in Settings.",
      "Freeze reports tell more precisely what happened, so slowdowns get fixed sooner."
    ],
    "fixed": [
      "In a project's room, a message a session had already read with its prompt came back to it again, and a session's agreements stayed after its work ended."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Drag files to the chat",
            "es-ES": "Arrastra archivos al chat",
            "fr-FR": "Glissez vos fichiers",
            "de-DE": "Dateien in den Chat",
            "it-IT": "Trascina file in chat",
            "pt-BR": "Arraste arquivos ao chat",
            "id-ID": "Seret file ke chat",
            "ja-JP": "ファイルをドラッグ",
            "ko-KR": "파일을 끌어다 놓기",
            "hi-IN": "फ़ाइलें खींचकर डालें"
          },
          "desc": {
            "en-US": "Drop a file or folder from the Files panel on the chat to mention it.",
            "es-ES": "Suelta un archivo o carpeta del panel Archivos en el chat para mencionarlo.",
            "fr-FR": "Déposez un fichier ou dossier du panneau Fichiers pour le mentionner.",
            "de-DE": "Zieh eine Datei oder einen Ordner aus Dateien in den Chat.",
            "it-IT": "Trascina un file o una cartella dal pannello File per citarlo.",
            "pt-BR": "Solte um arquivo ou pasta do painel Arquivos no chat para citá-lo.",
            "id-ID": "Lepas file atau folder dari panel File ke chat untuk menyebutnya.",
            "ja-JP": "ファイルパネルからチャットへドロップすると参照できます。",
            "ko-KR": "파일 패널에서 채팅으로 끌어 놓으면 언급됩니다.",
            "hi-IN": "फ़ाइल पैनल से फ़ाइल या फ़ोल्डर चैट में छोड़ें।"
          },
          "scene": {
            "kind": "reply",
            "quote": {
              "en-US": "Look at these",
              "es-ES": "Mira estos",
              "fr-FR": "Regarde ceux-ci",
              "de-DE": "Schau dir die an",
              "it-IT": "Guarda questi",
              "pt-BR": "Olha estes",
              "id-ID": "Lihat ini",
              "ja-JP": "これを見て",
              "ko-KR": "이것 좀 봐",
              "hi-IN": "इन्हें देखो"
            },
            "attach": [
              { "icon": "folder", "label": "src" },
              { "icon": "file", "label": "App.tsx" }
            ]
          }
        },
        {
          "title": {
            "en-US": "Plan usage at a glance",
            "es-ES": "Tu plan, de un vistazo",
            "fr-FR": "Votre forfait d'un coup d'œil",
            "de-DE": "Dein Plan im Blick",
            "it-IT": "Il piano a colpo d'occhio",
            "pt-BR": "Seu plano num relance",
            "id-ID": "Pemakaian paket sekilas",
            "ja-JP": "プランの使用量",
            "ko-KR": "플랜 사용량 한눈에",
            "hi-IN": "प्लान उपयोग एक नज़र में"
          },
          "desc": {
            "en-US": "A ring by your account shows your plan's limits and when they reset.",
            "es-ES": "Un anillo junto a tu cuenta muestra los límites del plan y cuándo se reinician.",
            "fr-FR": "Un anneau près du compte montre les limites et leur remise à zéro.",
            "de-DE": "Ein Ring am Konto zeigt Limits und wann sie zurückgesetzt werden.",
            "it-IT": "Un anello accanto all'account mostra i limiti e quando si azzerano.",
            "pt-BR": "Um anel ao lado da conta mostra os limites e quando reiniciam.",
            "id-ID": "Cincin di samping akun menunjukkan batas paket dan kapan direset.",
            "ja-JP": "アカウント横のリングで上限とリセット時刻を確認できます。",
            "ko-KR": "계정 옆 링에서 한도와 초기화 시간을 봅니다.",
            "hi-IN": "खाते के पास रिंग सीमाएँ और रीसेट समय दिखाती है।"
          },
          "scene": { "kind": "icon", "icon": "gauge" }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "その他",
            "ko-KR": "그리고",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "Smaller changes in this version.",
            "es-ES": "Cambios más pequeños de esta versión.",
            "fr-FR": "Petits changements de cette version.",
            "de-DE": "Kleinere Änderungen dieser Version.",
            "it-IT": "Modifiche minori di questa versione.",
            "pt-BR": "Mudanças menores desta versão.",
            "id-ID": "Perubahan kecil di versi ini.",
            "ja-JP": "このバージョンの細かな変更。",
            "ko-KR": "이번 버전의 작은 변경 사항.",
            "hi-IN": "इस संस्करण के छोटे बदलाव।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "improved",
                "text": {
                  "en-US": "Index now starts at once, even while sessions answer.",
                  "es-ES": "Indexar ahora empieza al momento, aunque haya sesiones.",
                  "fr-FR": "Indexer démarre tout de suite, même en pleine réponse.",
                  "de-DE": "Jetzt indexieren startet sofort, auch während Antworten.",
                  "it-IT": "Indicizza ora parte subito, anche durante le risposte.",
                  "pt-BR": "Indexar agora começa na hora, mesmo com sessões ativas.",
                  "id-ID": "Indeks sekarang langsung mulai, meski sesi menjawab.",
                  "ja-JP": "「今すぐインデックス」が応答中でもすぐ始まります。",
                  "ko-KR": "지금 색인이 응답 중에도 바로 시작됩니다.",
                  "hi-IN": "अभी इंडेक्स करें तुरंत शुरू होता है।"
                }
              },
              {
                "tag": "improved",
                "text": {
                  "en-US": "The browser's first page opens without holding up the app.",
                  "es-ES": "La primera página del navegador ya no frena la app.",
                  "fr-FR": "La 1re page du navigateur ne bloque plus l'app.",
                  "de-DE": "Die erste Browserseite bremst die App nicht mehr.",
                  "it-IT": "La prima pagina del browser non blocca più l'app.",
                  "pt-BR": "A primeira página do navegador não trava mais o app.",
                  "id-ID": "Halaman pertama browser tak lagi menahan aplikasi.",
                  "ja-JP": "ブラウザの最初のページでアプリが止まりません。",
                  "ko-KR": "브라우저 첫 페이지가 앱을 멈추지 않습니다.",
                  "hi-IN": "ब्राउज़र का पहला पेज ऐप को नहीं रोकता।"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.9.4",
    "date": "December 14, 2026",
    "improved": [
      "Nyxs opens faster. At start it loads only what the first screen needs, and only the language you use; the agent, the video tools and the rest load in the background once the app is on screen. The chat is ready up to 14% sooner, and the slower the computer, the more it shows.",
      "Nyxs checks your settings files for changes with one call instead of six, and in an SSH project with one trip to the server instead of five. A file saved twice in the same instant is noticed too."
    ],
    "fixed": [
      "When a reply hit the output token limit while writing a file, every later message in that chat failed with \"Tool result is missing for tool call\". The cut call is now reported to the model as not run, its card says it stopped instead of showing a change that never happened, and the agent goes on to do the work in smaller pieces."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Nyxs opens faster",
            "es-ES": "Nyxs abre más rápido",
            "fr-FR": "Nyxs s'ouvre plus vite",
            "de-DE": "Nyxs startet schneller",
            "it-IT": "Nyxs si apre prima",
            "pt-BR": "Nyxs abre mais rápido",
            "id-ID": "Nyxs terbuka lebih cepat",
            "ja-JP": "起動がより速く",
            "ko-KR": "더 빨라진 시작",
            "hi-IN": "तेज़ शुरुआत"
          },
          "desc": {
            "en-US": "At start it loads only what the first screen needs; the agent and the rest come after.",
            "es-ES": "Al abrir carga solo lo que necesita la primera pantalla; el agente y lo demás, después.",
            "fr-FR": "Au lancement, seul le premier écran est chargé ; l'agent et le reste viennent après.",
            "de-DE": "Beim Start lädt nur der erste Bildschirm; der Agent und der Rest kommen danach.",
            "it-IT": "All'avvio carica solo la prima schermata; l'agente e il resto arrivano dopo.",
            "pt-BR": "Ao abrir, carrega só a primeira tela; o agente e o resto vêm depois.",
            "id-ID": "Saat dibuka, hanya layar pertama yang dimuat; agen dan lainnya menyusul.",
            "ja-JP": "起動時は最初の画面だけを読み込み、エージェントなどは後から読み込みます。",
            "ko-KR": "시작할 때 첫 화면만 불러오고, 에이전트와 나머지는 나중에 불러옵니다.",
            "hi-IN": "शुरू में सिर्फ़ पहली स्क्रीन लोड होती है; एजेंट और बाकी बाद में आते हैं।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "wave"
              },
              {
                "pose": "celebrate",
                "label": {
                  "en-US": "Ready sooner",
                  "es-ES": "Lista antes",
                  "fr-FR": "Prête plus tôt",
                  "de-DE": "Schneller bereit",
                  "it-IT": "Pronta prima",
                  "pt-BR": "Pronta antes",
                  "id-ID": "Siap lebih cepat",
                  "ja-JP": "すぐに準備完了",
                  "ko-KR": "더 빨리 준비",
                  "hi-IN": "जल्दी तैयार"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Cut replies go on",
            "es-ES": "Sigue tras un corte",
            "fr-FR": "Reprise après coupure",
            "de-DE": "Weiter nach Abbruch",
            "it-IT": "Riprende dopo un taglio",
            "pt-BR": "Segue após um corte",
            "id-ID": "Lanjut setelah terpotong",
            "ja-JP": "途中で切れても続行",
            "ko-KR": "끊겨도 계속 진행",
            "hi-IN": "कटने पर भी जारी"
          },
          "desc": {
            "en-US": "A reply cut off mid-file no longer breaks the chat: the agent redoes it in smaller parts.",
            "es-ES": "Si una respuesta se corta a mitad de un archivo, el chat sigue y lo rehace por partes.",
            "fr-FR": "Une réponse coupée ne bloque plus le chat : l'agent refait le fichier par morceaux.",
            "de-DE": "Bricht eine Antwort mitten in einer Datei ab, macht der Agent sie in Teilen neu.",
            "it-IT": "Una risposta interrotta non blocca più la chat: l'agente rifà il file a pezzi.",
            "pt-BR": "Uma resposta cortada não trava mais o chat: o agente refaz o arquivo por partes.",
            "id-ID": "Balasan yang terpotong tak lagi merusak chat: agen membuat ulang file per bagian.",
            "ja-JP": "ファイルの途中で返信が切れても、チャットは止まらず小分けに作り直します。",
            "ko-KR": "답변이 파일 중간에 끊겨도 채팅이 멈추지 않고 나눠서 다시 작성합니다.",
            "hi-IN": "जवाब बीच में कटने पर भी चैट नहीं रुकती: एजेंट फ़ाइल को हिस्सों में फिर बनाता है।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "code",
                "label": {
                  "en-US": "Writing the page",
                  "es-ES": "Escribe la página",
                  "fr-FR": "Écrit la page",
                  "de-DE": "Schreibt die Seite",
                  "it-IT": "Scrive la pagina",
                  "pt-BR": "Escreve a página",
                  "id-ID": "Menulis halaman",
                  "ja-JP": "ページを作成中",
                  "ko-KR": "페이지 작성 중",
                  "hi-IN": "पेज लिख रहा है"
                }
              },
              {
                "pose": "surprised",
                "label": {
                  "en-US": "Out of tokens",
                  "es-ES": "Sin tokens",
                  "fr-FR": "Plus de tokens",
                  "de-DE": "Tokens alle",
                  "it-IT": "Token finiti",
                  "pt-BR": "Sem tokens",
                  "id-ID": "Token habis",
                  "ja-JP": "トークン切れ",
                  "ko-KR": "토큰 소진",
                  "hi-IN": "टोकन खत्म"
                }
              },
              {
                "pose": "code",
                "label": {
                  "en-US": "In smaller parts",
                  "es-ES": "Por partes",
                  "fr-FR": "Par morceaux",
                  "de-DE": "In Teilen",
                  "it-IT": "A pezzi",
                  "pt-BR": "Por partes",
                  "id-ID": "Per bagian",
                  "ja-JP": "小分けに作成",
                  "ko-KR": "나눠서 작성",
                  "hi-IN": "हिस्सों में"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Und außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "そのほか",
            "ko-KR": "그리고",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "Settings are watched with less work, on this computer and over SSH.",
            "es-ES": "Los ajustes se vigilan con menos trabajo, en este equipo y por SSH.",
            "fr-FR": "Les réglages sont surveillés avec moins d'effort, ici et en SSH.",
            "de-DE": "Einstellungen werden sparsamer überwacht, lokal und über SSH.",
            "it-IT": "Le impostazioni si controllano con meno lavoro, qui e via SSH.",
            "pt-BR": "As configurações são vigiadas com menos trabalho, aqui e por SSH.",
            "id-ID": "Pengaturan dipantau dengan lebih hemat, di sini dan lewat SSH.",
            "ja-JP": "設定の監視が軽くなりました。この PC でも SSH でも。",
            "ko-KR": "설정 감시가 더 가벼워졌습니다. 이 PC와 SSH 모두.",
            "hi-IN": "सेटिंग्स पर नज़र अब कम काम में, यहाँ भी और SSH पर भी।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "improved",
                "text": {
                  "en-US": "Settings checked in one call, one trip over SSH.",
                  "es-ES": "Ajustes revisados en una llamada, un viaje por SSH.",
                  "fr-FR": "Réglages vérifiés en un appel, un aller en SSH.",
                  "de-DE": "Einstellungen in einem Aufruf geprüft, auch per SSH.",
                  "it-IT": "Impostazioni controllate in una chiamata, anche SSH.",
                  "pt-BR": "Configurações vistas numa chamada, uma ida por SSH.",
                  "id-ID": "Pengaturan dicek dalam satu panggilan, juga SSH.",
                  "ja-JP": "設定の確認を1回の呼び出しに。SSH でも1往復。",
                  "ko-KR": "설정 확인을 한 번의 호출로, SSH도 한 번에.",
                  "hi-IN": "सेटिंग्स की जाँच एक कॉल में, SSH पर भी एक बार।"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.9.3",
    "date": "December 14, 2026",
    "added": [
      "The open session's name is now in the title bar, over the chat. Click it to rename the session, or open its menu from the button beside it.",
      "Drop files anywhere on the chat to attach them. A sign covers the chat while you hold them over it, and in a split view they go to the chat under the pointer."
    ],
    "improved": [
      "Nyxs' light theme now has a white background with neutral greys, instead of the cream one.",
      "The title bar has a line under its whole width, and new icons for the menu, the sidebar, and going back and forward."
    ],
    "fixed": [
      "On Windows, an update could stop with \"Insufficient permissions to close Nyxs\" and had to be started again. The installer now waits for Nyxs to finish closing.",
      "After the window was made small, the side panel didn't get its width back when the window grew again.",
      "A file dropped on a queued message was lost. It's now attached to your message."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Your session's name on top",
            "es-ES": "El nombre, siempre a la vista",
            "fr-FR": "Le nom toujours visible",
            "de-DE": "Der Name immer im Blick",
            "it-IT": "Il nome sempre in vista",
            "pt-BR": "O nome sempre à vista",
            "id-ID": "Nama sesi selalu terlihat",
            "ja-JP": "セッション名をいつも表示",
            "ko-KR": "항상 보이는 세션 이름",
            "hi-IN": "सत्र का नाम हमेशा सामने"
          },
          "desc": {
            "en-US": "The title bar shows the open session. Click its name to change it, or open its menu.",
            "es-ES": "La barra de título muestra la sesión abierta. Haz clic en el nombre para cambiarlo.",
            "fr-FR": "La barre de titre montre la session ouverte. Cliquez sur son nom pour le changer.",
            "de-DE": "Die Titelleiste zeigt die offene Sitzung. Klick auf den Namen, um ihn zu ändern.",
            "it-IT": "La barra del titolo mostra la sessione aperta. Fai clic sul nome per cambiarlo.",
            "pt-BR": "A barra de título mostra a sessão aberta. Clique no nome para mudá-lo.",
            "id-ID": "Bilah judul menampilkan sesi yang terbuka. Klik namanya untuk mengubahnya.",
            "ja-JP": "開いているセッションをタイトルバーに表示。名前をクリックして変更できます。",
            "ko-KR": "제목 표시줄에 열린 세션이 보입니다. 이름을 클릭해 바꾸세요.",
            "hi-IN": "टाइटल बार में खुला सत्र दिखता है। नाम बदलने के लिए उस पर क्लिक करें।"
          },
          "scene": {
            "kind": "icon",
            "icon": "message"
          }
        },
        {
          "title": {
            "en-US": "Drop files anywhere",
            "es-ES": "Suelta archivos donde sea",
            "fr-FR": "Déposez-les où vous voulez",
            "de-DE": "Dateien überall ablegen",
            "it-IT": "Rilascia i file ovunque",
            "pt-BR": "Solte arquivos onde quiser",
            "id-ID": "Lepas file di mana saja",
            "ja-JP": "ファイルはどこでもドロップ",
            "ko-KR": "파일을 어디에나 놓으세요",
            "hi-IN": "फ़ाइलें कहीं भी छोड़ें"
          },
          "desc": {
            "en-US": "Drag them over any part of the chat and they're attached to your message.",
            "es-ES": "Arrástralos a cualquier parte del chat y se adjuntan a tu mensaje.",
            "fr-FR": "Glissez vos fichiers n'importe où sur le chat : ils sont joints au message.",
            "de-DE": "Zieh sie irgendwo auf den Chat, und sie hängen an deiner Nachricht.",
            "it-IT": "Trascinali in qualsiasi punto della chat e si allegano al messaggio.",
            "pt-BR": "Arraste para qualquer parte do chat e eles são anexados à sua mensagem.",
            "id-ID": "Seret ke bagian mana pun di chat dan file dilampirkan ke pesan Anda.",
            "ja-JP": "チャットのどこにドラッグしても、メッセージに添付されます。",
            "ko-KR": "채팅 어디로든 끌어오면 메시지에 첨부됩니다.",
            "hi-IN": "चैट में कहीं भी खींचें, वे आपके संदेश से जुड़ जाएँगी।"
          },
          "scene": {
            "kind": "reply",
            "quote": {
              "en-US": "Compare these two files",
              "es-ES": "Compara estos dos archivos",
              "fr-FR": "Compare ces deux fichiers",
              "de-DE": "Vergleiche diese Dateien",
              "it-IT": "Confronta questi due file",
              "pt-BR": "Compare estes dois arquivos",
              "id-ID": "Bandingkan dua file ini",
              "ja-JP": "この2つを比べて",
              "ko-KR": "이 두 파일을 비교해 줘",
              "hi-IN": "इन दो फ़ाइलों की तुलना करो"
            },
            "attach": [
              {
                "icon": "file",
                "label": "notes.md"
              },
              {
                "icon": "image",
                "label": "ui.png"
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Und außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "そのほか",
            "ko-KR": "그 밖에도",
            "hi-IN": "और साथ में"
          },
          "desc": {
            "en-US": "The side panel also keeps the width you gave it when the window changes size.",
            "es-ES": "El panel lateral también conserva su ancho cuando la ventana cambia de tamaño.",
            "fr-FR": "Le panneau latéral garde aussi sa largeur quand la fenêtre change de taille.",
            "de-DE": "Auch der Seitenbereich behält seine Breite, wenn sich die Fenstergröße ändert.",
            "it-IT": "Anche il pannello laterale mantiene la larghezza se la finestra cambia.",
            "pt-BR": "O painel lateral também mantém a largura quando a janela muda de tamanho.",
            "id-ID": "Panel samping juga mempertahankan lebarnya saat ukuran jendela berubah.",
            "ja-JP": "ウィンドウの大きさが変わっても、サイドパネルの幅は保たれます。",
            "ko-KR": "창 크기가 바뀌어도 사이드 패널의 너비가 유지됩니다.",
            "hi-IN": "विंडो का आकार बदलने पर भी साइड पैनल की चौड़ाई बनी रहती है।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "improved",
                "text": {
                  "en-US": "The light theme is now white",
                  "es-ES": "El tema claro ahora es blanco",
                  "fr-FR": "Le thème clair est maintenant blanc",
                  "de-DE": "Das helle Design ist jetzt weiß",
                  "it-IT": "Il tema chiaro ora è bianco",
                  "pt-BR": "O tema claro agora é branco",
                  "id-ID": "Tema terang kini putih",
                  "ja-JP": "ライトテーマが白い背景に",
                  "ko-KR": "라이트 테마 배경이 흰색으로",
                  "hi-IN": "लाइट थीम अब सफ़ेद है"
                }
              },
              {
                "tag": "fixed",
                "text": {
                  "en-US": "Updates no longer stop while closing Nyxs",
                  "es-ES": "Las actualizaciones ya no se paran al cerrar Nyxs",
                  "fr-FR": "La mise à jour ne bloque plus à la fermeture",
                  "de-DE": "Updates stoppen nicht mehr beim Schließen",
                  "it-IT": "Gli aggiornamenti non si bloccano più in chiusura",
                  "pt-BR": "As atualizações não param mais ao fechar o Nyxs",
                  "id-ID": "Pembaruan tidak lagi terhenti saat menutup Nyxs",
                  "ja-JP": "更新がNyxsの終了中に止まる問題を修正",
                  "ko-KR": "Nyxs 종료 중 업데이트가 멈추지 않음",
                  "hi-IN": "Nyxs बंद होते समय अपडेट अब नहीं रुकता"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.9.2",
    "date": "December 14, 2026",
    "added": [
      "The side panel now has tabs: each page of the browser, each terminal, Files, Changes and the rest open in one panel. Drag the tabs to arrange them, and one button in the title bar shows or hides it all.",
      "Choose how full a Claude chat gets before its older messages are summarized, from the new context panel: 1M, 500K, 400K, 300K or automatic. A lower size uses less of your plan.",
      "Measure a page while you pick an element in the browser: hold Alt (⌥ on a Mac) to see its size, its corners and the distance to what's around it."
    ],
    "improved": [
      "The context ring is now a small bar, and its panel lists what fills the chat: tools, skills, messages and the free space.",
      "The browser's element picker names what you point at, and its toolbar shows only the tools you need at each moment.",
      "On a Mac, menus and dialogs open over a website without hiding it, and the browser can take screenshots.",
      "Animated themes and replies being written use less of the processor and the graphics card."
    ],
    "fixed": [
      "On a Mac, signing in to a site with Google failed in the built-in browser: its window was blocked or opened as two tabs.",
      "On a Mac, the page vanished when you pointed at the element picker's button.",
      "Changing how much context Claude uses had no effect on a chat already open. It now applies from your next message."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "One panel, with tabs",
            "es-ES": "Un panel con pestañas",
            "fr-FR": "Un panneau à onglets",
            "de-DE": "Ein Bereich mit Tabs",
            "it-IT": "Un pannello a schede",
            "pt-BR": "Um painel com abas",
            "id-ID": "Satu panel, banyak tab",
            "ja-JP": "タブ式のパネル",
            "ko-KR": "탭이 있는 패널 하나",
            "hi-IN": "एक पैनल, कई टैब"
          },
          "desc": {
            "en-US": "Pages, terminals, files and changes open side by side as tabs. Drag to arrange them.",
            "es-ES": "Páginas, terminales, archivos y cambios se abren como pestañas. Arrástralas a tu gusto.",
            "fr-FR": "Pages, terminaux, fichiers et modifications s'ouvrent en onglets à faire glisser.",
            "de-DE": "Seiten, Terminals, Dateien und Änderungen öffnen sich als Tabs, die du ziehen kannst.",
            "it-IT": "Pagine, terminali, file e modifiche si aprono in schede da trascinare a piacere.",
            "pt-BR": "Páginas, terminais, arquivos e alterações abrem em abas. Arraste para organizar.",
            "id-ID": "Halaman, terminal, file, dan perubahan terbuka sebagai tab yang bisa diseret.",
            "ja-JP": "ページ、ターミナル、ファイル、変更がタブで開き、ドラッグで並べ替え。",
            "ko-KR": "페이지, 터미널, 파일, 변경 사항이 탭으로 열리고 끌어서 정리합니다.",
            "hi-IN": "पेज, टर्मिनल, फ़ाइलें और बदलाव टैब में खुलते हैं। खींचकर क्रम बदलें।"
          },
          "scene": {
            "kind": "icon",
            "icon": "panel"
          }
        },
        {
          "title": {
            "en-US": "You set the context",
            "es-ES": "Tú pones el límite",
            "fr-FR": "À vous de fixer la limite",
            "de-DE": "Du setzt das Limit",
            "it-IT": "Il limite lo scegli tu",
            "pt-BR": "Você define o limite",
            "id-ID": "Anda atur batasnya",
            "ja-JP": "上限は自分で決める",
            "ko-KR": "한도는 직접 정하세요",
            "hi-IN": "सीमा आप तय करें"
          },
          "desc": {
            "en-US": "See what fills a chat and choose when Claude summarizes it. Lower uses less plan.",
            "es-ES": "Mira qué llena el chat y elige cuándo lo resume Claude. Más bajo gasta menos plan.",
            "fr-FR": "Voyez ce qui remplit le chat et choisissez quand Claude le résume.",
            "de-DE": "Sieh, was den Chat füllt, und wähle, wann Claude ihn zusammenfasst.",
            "it-IT": "Vedi cosa riempie la chat e scegli quando Claude la riassume.",
            "pt-BR": "Veja o que enche o chat e escolha quando o Claude o resume.",
            "id-ID": "Lihat isi chat dan pilih kapan Claude meringkasnya.",
            "ja-JP": "チャットの中身を確認し、Claudeが要約するタイミングを選べます。",
            "ko-KR": "채팅을 채우는 항목을 보고 Claude가 요약할 시점을 고르세요.",
            "hi-IN": "देखें चैट किससे भरी है और चुनें कि Claude कब सारांश बनाए।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "search",
                "label": {
                  "en-US": "280K of 1M",
                  "es-ES": "280 mil de 1 M",
                  "fr-FR": "280 k sur 1 M",
                  "de-DE": "280k von 1 Mio.",
                  "it-IT": "280K su 1 M",
                  "pt-BR": "280 mil de 1 mi",
                  "id-ID": "280 rb dari 1 jt",
                  "ja-JP": "28万 / 100万",
                  "ko-KR": "28만 / 100만",
                  "hi-IN": "2.8 / 10 लाख"
                }
              },
              {
                "pose": "think",
                "label": {
                  "en-US": "Summarizing…",
                  "es-ES": "Resumiendo…",
                  "fr-FR": "Je résume…",
                  "de-DE": "Fasse zusammen…",
                  "it-IT": "Riassumo…",
                  "pt-BR": "Resumindo…",
                  "id-ID": "Meringkas…",
                  "ja-JP": "要約中…",
                  "ko-KR": "요약 중…",
                  "hi-IN": "सारांश…"
                }
              },
              {
                "pose": "celebrate",
                "label": {
                  "en-US": "Room again",
                  "es-ES": "Hay sitio otra vez",
                  "fr-FR": "De la place",
                  "de-DE": "Wieder Platz",
                  "it-IT": "C'è di nuovo spazio",
                  "pt-BR": "Espaço de novo",
                  "id-ID": "Lega lagi",
                  "ja-JP": "空きができた",
                  "ko-KR": "다시 여유 있음",
                  "hi-IN": "फिर से जगह"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Pick and measure",
            "es-ES": "Elige y mide",
            "fr-FR": "Choisir et mesurer",
            "de-DE": "Auswählen und messen",
            "it-IT": "Scegli e misura",
            "pt-BR": "Escolha e meça",
            "id-ID": "Pilih dan ukur",
            "ja-JP": "選んで測る",
            "ko-KR": "고르고 측정하기",
            "hi-IN": "चुनें और मापें"
          },
          "desc": {
            "en-US": "Point at part of a page to see its name. Hold Alt for its size and distances.",
            "es-ES": "Señala algo de una página y verás su nombre. Mantén Alt para ver sus medidas.",
            "fr-FR": "Pointez un élément pour voir son nom. Maintenez Alt pour ses mesures.",
            "de-DE": "Zeige auf ein Element, um seinen Namen zu sehen. Halte Alt für die Maße.",
            "it-IT": "Punta un elemento per vederne il nome. Tieni premuto Alt per le misure.",
            "pt-BR": "Aponte um elemento para ver o nome. Segure Alt para ver as medidas.",
            "id-ID": "Arahkan ke elemen untuk melihat namanya. Tahan Alt untuk ukurannya.",
            "ja-JP": "要素を指すと名前を表示。Altを押すとサイズと距離がわかります。",
            "ko-KR": "요소를 가리키면 이름이 보이고, Alt를 누르면 크기와 거리가 나옵니다.",
            "hi-IN": "किसी हिस्से पर जाएँ और नाम देखें। माप के लिए Alt दबाए रखें।"
          },
          "scene": {
            "kind": "browser",
            "url": "localhost:3000/pricing",
            "element": {
              "en-US": "Choose plan",
              "es-ES": "Elegir plan",
              "fr-FR": "Choisir",
              "de-DE": "Plan wählen",
              "it-IT": "Scegli piano",
              "pt-BR": "Escolher plano",
              "id-ID": "Pilih paket",
              "ja-JP": "プランを選ぶ",
              "ko-KR": "요금제 선택",
              "hi-IN": "प्लान चुनें"
            },
            "selector": "button.plan"
          }
        },
        {
          "title": {
            "en-US": "The browser on a Mac",
            "es-ES": "El navegador en Mac",
            "fr-FR": "Le navigateur sur Mac",
            "de-DE": "Der Browser am Mac",
            "it-IT": "Il browser su Mac",
            "pt-BR": "O navegador no Mac",
            "id-ID": "Browser di Mac",
            "ja-JP": "Macのブラウザ",
            "ko-KR": "Mac의 브라우저",
            "hi-IN": "Mac पर ब्राउज़र"
          },
          "desc": {
            "en-US": "Google sign-in works, menus open over the page, and you can take screenshots.",
            "es-ES": "Ya entra con Google, los menús salen sobre la página y puedes hacer capturas.",
            "fr-FR": "Connexion Google, menus par-dessus la page et captures d'écran : tout marche.",
            "de-DE": "Google-Anmeldung, Menüs über der Seite und Screenshots funktionieren jetzt.",
            "it-IT": "Accesso con Google, menu sopra la pagina e screenshot: ora funziona tutto.",
            "pt-BR": "Login com Google, menus sobre a página e capturas de tela agora funcionam.",
            "id-ID": "Masuk dengan Google, menu di atas halaman, dan tangkapan layar kini bisa.",
            "ja-JP": "Googleログイン、ページ上のメニュー、スクリーンショットに対応。",
            "ko-KR": "Google 로그인, 페이지 위 메뉴, 스크린샷이 이제 됩니다.",
            "hi-IN": "Google साइन इन, पेज के ऊपर मेन्यू और स्क्रीनशॉट अब काम करते हैं।"
          },
          "scene": {
            "kind": "reply",
            "quote": {
              "en-US": "This button is too close",
              "es-ES": "Este botón está muy pegado",
              "fr-FR": "Ce bouton est trop près",
              "de-DE": "Dieser Button ist zu nah",
              "it-IT": "Pulsante troppo vicino",
              "pt-BR": "Este botão está perto demais",
              "id-ID": "Tombol ini terlalu dekat",
              "ja-JP": "このボタンが近すぎる",
              "ko-KR": "이 버튼이 너무 가까워요",
              "hi-IN": "यह बटन बहुत पास है"
            },
            "attach": [
              {
                "icon": "image",
                "label": "screenshot.png"
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Und außerdem",
            "it-IT": "E anche",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "さらに",
            "ko-KR": "그리고 또",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "Small things that make a difference every day.",
            "es-ES": "Detalles que se notan en el día a día.",
            "fr-FR": "De petits détails qui comptent au quotidien.",
            "de-DE": "Kleinigkeiten, die man jeden Tag merkt.",
            "it-IT": "Piccole cose che si notano ogni giorno.",
            "pt-BR": "Detalhes que fazem diferença no dia a dia.",
            "id-ID": "Hal kecil yang terasa setiap hari.",
            "ja-JP": "毎日の使いやすさを支える細かな改善。",
            "ko-KR": "매일 쓸 때 느껴지는 작은 개선입니다.",
            "hi-IN": "रोज़ के काम में फ़र्क लाने वाली छोटी बातें।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "improved",
                "text": {
                  "en-US": "Animated themes use less of your computer",
                  "es-ES": "Los temas animados gastan menos equipo",
                  "fr-FR": "Les thèmes animés consomment moins",
                  "de-DE": "Animierte Designs brauchen weniger Leistung",
                  "it-IT": "I temi animati consumano meno",
                  "pt-BR": "Os temas animados gastam menos",
                  "id-ID": "Tema animasi lebih hemat daya",
                  "ja-JP": "アニメーションテーマがより軽く",
                  "ko-KR": "애니메이션 테마가 더 가벼워짐",
                  "hi-IN": "एनिमेटेड थीम अब हल्की हैं"
                }
              },
              {
                "tag": "fixed",
                "text": {
                  "en-US": "A new context size reaches open chats",
                  "es-ES": "El límite nuevo llega a los chats abiertos",
                  "fr-FR": "La nouvelle limite vaut pour les chats ouverts",
                  "de-DE": "Neues Limit gilt auch für offene Chats",
                  "it-IT": "Il nuovo limite vale nelle chat aperte",
                  "pt-BR": "O novo limite vale nos chats abertos",
                  "id-ID": "Batas baru berlaku di chat terbuka",
                  "ja-JP": "新しい上限が開いているチャットにも適用",
                  "ko-KR": "새 한도가 열린 채팅에도 적용됨",
                  "hi-IN": "नई सीमा खुली चैट पर भी लागू"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.9.1",
    "date": "December 14, 2026",
    "added": [
      "Replies can draw charts, diagrams, formulas, step-by-step guides and comparisons in the chat.",
      "Ask about the weather, places or a trip and the reply comes with cards: the forecast, a map with photos of each place, or a plan by days. Recipes, quizzes, study cards, drafts and translations have theirs too.",
      "When the agent uses web pages, it cites each one next to what it says, and they are gathered under the reply with their icons. Web searches show their results.",
      "Pictures in a reply come together in a gallery with a viewer. A visual can be opened larger, saved as an image or downloaded as SVG."
    ],
    "improved": [
      "Long chats with pictures no longer weigh on the window while a reply is being written.",
      "The project's semantic index uses a fraction of the memory, is let go when you don't use it, and finds faster.",
      "Changes lists and counts every file, even with thousands of them, and comparing large files no longer freezes the window.",
      "The Git bar runs half as many Git processes.",
      "Replies from Codex, Cursor, Grok and the other command-line agents arrive more smoothly.",
      "The permission modes have new icons.",
      "Deleting a session also clears its messages from the project's room, and Nyxs' extra copy of it goes after a week."
    ],
    "fixed": [
      "A comment in Changes could end up pointing at other code after the agent edited the file. It now follows its line, and what you are writing isn't lost when the view refreshes.",
      "Changes marked files as too large when they weren't.",
      "Searching past sessions could miss the end of some replies.",
      "Local pages in the built-in browser didn't load their own fonts and module scripts.",
      "With two copies of Nyxs open, one could damage the other's semantic index.",
      "Italics inside bold text left loose asterisks in replies.",
      "In 3D videos, dogs and cats sank into the ground when they sat or lay down."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Replies with cards",
            "es-ES": "Respuestas con tarjetas",
            "fr-FR": "Réponses en cartes",
            "de-DE": "Antworten mit Karten",
            "it-IT": "Risposte con schede",
            "pt-BR": "Respostas com cartões",
            "id-ID": "Balasan berupa kartu",
            "ja-JP": "カードで届く返信",
            "ko-KR": "카드로 받는 답변",
            "hi-IN": "कार्ड वाले जवाब"
          },
          "desc": {
            "en-US": "Charts, maps, the weather, recipes or a trip by days, drawn in the chat.",
            "es-ES": "Gráficas, mapas, el tiempo, recetas o un viaje por días, dibujados en el chat.",
            "fr-FR": "Graphiques, cartes, météo, recettes ou voyage jour par jour, dans le chat.",
            "de-DE": "Diagramme, Karten, Wetter, Rezepte oder Reisepläne, direkt im Chat.",
            "it-IT": "Grafici, mappe, meteo, ricette o un viaggio giorno per giorno, nella chat.",
            "pt-BR": "Gráficos, mapas, o tempo, receitas ou uma viagem por dias, no chat.",
            "id-ID": "Grafik, peta, cuaca, resep, atau rencana perjalanan, langsung di chat.",
            "ja-JP": "グラフ、地図、天気、レシピ、旅の日程をチャットに表示。",
            "ko-KR": "차트, 지도, 날씨, 레시피, 여행 일정을 채팅에 그려 줍니다.",
            "hi-IN": "चार्ट, नक्शे, मौसम, रेसिपी या यात्रा की योजना, सीधे चैट में।"
          },
          "scene": {
            "kind": "reactions",
            "steps": [
              {
                "pose": "search",
                "text": {
                  "en-US": "weather in Rome?",
                  "es-ES": "¿qué tiempo hace?",
                  "fr-FR": "météo à Rome ?",
                  "de-DE": "wetter in rom?",
                  "it-IT": "che tempo fa a roma?",
                  "pt-BR": "tempo em roma?",
                  "id-ID": "cuaca di roma?",
                  "ja-JP": "ローマの天気は?",
                  "ko-KR": "로마 날씨 어때?",
                  "hi-IN": "रोम का मौसम?"
                }
              },
              {
                "pose": "celebrate",
                "text": {
                  "en-US": "plan a day in Rome",
                  "es-ES": "un día en roma",
                  "fr-FR": "une journée à rome",
                  "de-DE": "ein tag in rom",
                  "it-IT": "un giorno a roma",
                  "pt-BR": "um dia em roma",
                  "id-ID": "sehari di roma",
                  "ja-JP": "ローマで1日",
                  "ko-KR": "로마에서 하루",
                  "hi-IN": "रोम में एक दिन"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Sources at hand",
            "es-ES": "Las fuentes, a mano",
            "fr-FR": "Sources à portée",
            "de-DE": "Quellen griffbereit",
            "it-IT": "Fonti a portata",
            "pt-BR": "Fontes à mão",
            "id-ID": "Sumber mudah dilihat",
            "ja-JP": "出典がすぐわかる",
            "ko-KR": "바로 보는 출처",
            "hi-IN": "स्रोत सामने"
          },
          "desc": {
            "en-US": "Each page is cited next to what it says, and all of them wait under the reply.",
            "es-ES": "Cada página se cita junto a lo que dice, y todas esperan bajo la respuesta.",
            "fr-FR": "Chaque page est citée à côté de la phrase, et toutes attendent sous la réponse.",
            "de-DE": "Jede Seite steht neben ihrer Aussage, alle zusammen unter der Antwort.",
            "it-IT": "Ogni pagina è citata accanto alla frase, e tutte stanno sotto la risposta.",
            "pt-BR": "Cada página é citada junto à frase, e todas ficam embaixo da resposta.",
            "id-ID": "Tiap halaman dikutip di samping kalimatnya, semuanya ada di bawah balasan.",
            "ja-JP": "各ページを文の横に引用し、返信の下にまとめて表示。",
            "ko-KR": "각 페이지를 문장 옆에 인용하고 답변 아래에 모아 둡니다.",
            "hi-IN": "हर पेज अपनी बात के साथ दिखता है, और सभी जवाब के नीचे मिलते हैं।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "search",
                "label": {
                  "en-US": "Reading react.dev",
                  "es-ES": "Leo react.dev",
                  "fr-FR": "Je lis react.dev",
                  "de-DE": "Lese react.dev",
                  "it-IT": "Leggo react.dev",
                  "pt-BR": "Lendo react.dev",
                  "id-ID": "Baca react.dev",
                  "ja-JP": "react.devを確認",
                  "ko-KR": "react.dev 읽는 중",
                  "hi-IN": "react.dev पढ़ा"
                }
              },
              {
                "pose": "celebrate",
                "label": {
                  "en-US": "4 sources",
                  "es-ES": "4 fuentes",
                  "fr-FR": "4 sources",
                  "de-DE": "4 Quellen",
                  "it-IT": "4 fonti",
                  "pt-BR": "4 fontes",
                  "id-ID": "4 sumber",
                  "ja-JP": "出典4件",
                  "ko-KR": "출처 4개",
                  "hi-IN": "4 स्रोत"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Comments that follow",
            "es-ES": "Comentarios que siguen",
            "fr-FR": "Commentaires fidèles",
            "de-DE": "Kommentare bleiben dran",
            "it-IT": "Commenti che seguono",
            "pt-BR": "Comentários que seguem",
            "id-ID": "Komentar ikut kodenya",
            "ja-JP": "コードを追うコメント",
            "ko-KR": "코드를 따라가는 댓글",
            "hi-IN": "कोड के साथ टिप्पणी"
          },
          "desc": {
            "en-US": "In Changes, your comment stays on its line even if the agent goes on editing.",
            "es-ES": "En Cambios, tu comentario sigue en su línea aunque el agente siga editando.",
            "fr-FR": "Dans Modifications, votre commentaire reste sur sa ligne même si l'agent édite.",
            "de-DE": "In Änderungen bleibt dein Kommentar an seiner Zeile, auch wenn der Agent editiert.",
            "it-IT": "In Modifiche, il commento resta sulla sua riga anche se l'agente modifica.",
            "pt-BR": "Em Alterações, seu comentário fica na linha mesmo se o agente editar.",
            "id-ID": "Di Perubahan, komentar tetap di barisnya walau agen terus mengedit.",
            "ja-JP": "差分ビューのコメントは、編集が続いても元の行に残ります。",
            "ko-KR": "변경 사항의 댓글은 에이전트가 계속 편집해도 제 줄에 남습니다.",
            "hi-IN": "बदलावों में आपकी टिप्पणी अपनी लाइन पर रहती है, एजेंट बदलता रहे तब भी।"
          },
          "scene": {
            "kind": "reply",
            "quote": {
              "en-US": "const total = sum(items);",
              "es-ES": "const total = sum(items);",
              "fr-FR": "const total = sum(items);",
              "de-DE": "const total = sum(items);",
              "it-IT": "const total = sum(items);",
              "pt-BR": "const total = sum(items);",
              "id-ID": "const total = sum(items);",
              "ja-JP": "const total = sum(items);",
              "ko-KR": "const total = sum(items);",
              "hi-IN": "const total = sum(items);"
            },
            "attach": [
              {
                "icon": "message",
                "label": "cart.ts"
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Lighter and faster",
            "es-ES": "Más ligero y rápido",
            "fr-FR": "Plus léger et rapide",
            "de-DE": "Leichter und schneller",
            "it-IT": "Più leggero e veloce",
            "pt-BR": "Mais leve e rápido",
            "id-ID": "Lebih ringan dan cepat",
            "ja-JP": "より軽く、より速く",
            "ko-KR": "더 가볍고 빠르게",
            "hi-IN": "हल्का और तेज़"
          },
          "desc": {
            "en-US": "The project's index uses far less memory, and large diffs no longer freeze the window.",
            "es-ES": "El índice del proyecto ocupa mucha menos memoria y los diffs grandes no frenan.",
            "fr-FR": "L'index du projet prend bien moins de mémoire, et les gros diffs ne figent plus rien.",
            "de-DE": "Der Projektindex braucht viel weniger Speicher, große Diffs bremsen nicht mehr.",
            "it-IT": "L'indice del progetto usa molta meno memoria e i diff grandi non bloccano più.",
            "pt-BR": "O índice do projeto usa bem menos memória e diffs grandes não travam mais.",
            "id-ID": "Indeks proyek jauh lebih hemat memori, dan diff besar tidak lagi membeku.",
            "ja-JP": "インデックスのメモリを大幅に削減。大きな差分でも止まりません。",
            "ko-KR": "프로젝트 색인이 메모리를 훨씬 적게 쓰고, 큰 diff도 멈추지 않습니다.",
            "hi-IN": "प्रोजेक्ट का इंडेक्स बहुत कम मेमोरी लेता है, और बड़े diff पर विंडो नहीं अटकती।"
          },
          "scene": {
            "kind": "terminal",
            "lines": [
              {
                "kind": "cmd",
                "text": "search \"save session\""
              },
              {
                "kind": "ok",
                "text": "found in 6 ms"
              },
              {
                "kind": "cmd",
                "text": "git diff main"
              },
              {
                "kind": "ok",
                "text": "621 files in 0.3 s"
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Und außerdem",
            "it-IT": "E anche",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "さらに",
            "ko-KR": "그리고 또",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "New icons for the permission modes, and smoother replies from Codex and the rest.",
            "es-ES": "Iconos nuevos en los permisos y respuestas más fluidas de Codex y los demás.",
            "fr-FR": "Nouvelles icônes pour les permissions, et réponses plus fluides de Codex et autres.",
            "de-DE": "Neue Symbole für die Berechtigungen und flüssigere Antworten von Codex und Co.",
            "it-IT": "Nuove icone per i permessi e risposte più fluide da Codex e gli altri.",
            "pt-BR": "Novos ícones nas permissões e respostas mais fluidas do Codex e dos outros.",
            "id-ID": "Ikon baru untuk mode izin, dan balasan Codex dan lainnya lebih mulus.",
            "ja-JP": "権限モードの新アイコンと、Codexなどのよりなめらかな返信。",
            "ko-KR": "권한 모드의 새 아이콘과 Codex 등의 더 매끄러운 답변.",
            "hi-IN": "अनुमति मोड के नए आइकन, और Codex वगैरह के जवाब अब ज़्यादा सहज।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "fixed",
                "text": {
                  "en-US": "Local pages load their own fonts in the browser",
                  "es-ES": "Las páginas locales cargan sus fuentes en el navegador",
                  "fr-FR": "Les pages locales chargent leurs polices",
                  "de-DE": "Lokale Seiten laden ihre eigenen Schriften",
                  "it-IT": "Le pagine locali caricano i propri font",
                  "pt-BR": "Páginas locais carregam suas próprias fontes",
                  "id-ID": "Halaman lokal memuat font-nya sendiri",
                  "ja-JP": "ローカルページが自分のフォントを読み込みます",
                  "ko-KR": "로컬 페이지가 자체 글꼴을 불러옵니다",
                  "hi-IN": "लोकल पेज अपने फ़ॉन्ट लोड करते हैं"
                }
              },
              {
                "tag": "fixed",
                "text": {
                  "en-US": "Changes shows every new file, not only the first 50",
                  "es-ES": "Cambios enseña todos los archivos nuevos, no solo 50",
                  "fr-FR": "Modifications montre tous les nouveaux fichiers",
                  "de-DE": "Änderungen zeigt alle neuen Dateien, nicht nur 50",
                  "it-IT": "Modifiche mostra tutti i nuovi file, non solo 50",
                  "pt-BR": "Alterações mostra todos os arquivos novos, não só 50",
                  "id-ID": "Perubahan menampilkan semua file baru, bukan hanya 50",
                  "ja-JP": "差分に新規ファイルをすべて表示。50件までではなく",
                  "ko-KR": "변경 사항에 새 파일이 50개가 아니라 모두 나옵니다",
                  "hi-IN": "बदलावों में सभी नई फ़ाइलें दिखती हैं, सिर्फ़ 50 नहीं"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.9.0",
    "date": "December 13, 2026",
    "added": [
      "3D scenes in your videos play smoothly. Nyxs draws them in the background, starting with the shot under the playhead, and shows those pictures while the video plays; paused, you see the real scene. Change a shot and only what changed is drawn again.",
      "If a side panel fails, only that panel shows it, with a button to try again. The chat and the rest of the app go on.",
      "Your session renews itself while you use Nyxs, so you don't have to sign in every month. If it ends, a notice asks you to sign in again.",
      "The env key of your settings reaches the agent's commands, Claude Code and the other command-line agents.",
      "With a dark theme, Nyxs opens on a dark background with silver ink."
    ],
    "improved": [
      "While a video plays, the agent's checks wait their turn, so playback doesn't stutter.",
      "The agent asks before running code on a page where a password is filled in, and passwords come out masked in what it reads.",
      "The built-in browser no longer trusts what a page says about its frames, clicks and shortcuts.",
      "Search and Revert look inside folders named build, dist, target or coverage when Git doesn't ignore them.",
      "Error reports, if you have them on, say what Nyxs was doing and whether the PC was short of memory, CPU or disk. They never include your chats, code or file paths.",
      "The error screen is in your language."
    ],
    "fixed": [
      "The app could go down when a session started with the project's room open.",
      "After reloading with a reply running, part of it could appear twice and stay on screen in other sessions.",
      "An agent's browser could close while it was working in it.",
      "Changes marked files as too large when the diff was big.",
      "Revert could undo what you edited in another program while a permission was waiting.",
      "Videos being rendered, and the video player, went on after Nyxs closed abruptly on Windows.",
      "Opening a new session froze the spinners in the sidebar.",
      "The song stopped when the app reloaded."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Smooth 3D scenes",
            "es-ES": "Escenas 3D fluidas",
            "fr-FR": "Scènes 3D fluides",
            "de-DE": "Flüssige 3D-Szenen",
            "it-IT": "Scene 3D fluide",
            "pt-BR": "Cenas 3D fluidas",
            "id-ID": "Adegan 3D mulus",
            "ja-JP": "なめらかな3Dシーン",
            "ko-KR": "부드러운 3D 장면",
            "hi-IN": "बिना अटके 3D सीन"
          },
          "desc": {
            "en-US": "Your videos play without stutters. Change a shot and only that one is drawn again.",
            "es-ES": "Tus vídeos se ven sin tirones. Cambia un plano y solo se vuelve a dibujar ese.",
            "fr-FR": "Vos vidéos défilent sans à-coups. Modifiez un plan, lui seul est redessiné.",
            "de-DE": "Videos laufen ruckelfrei. Änderst du eine Szene, wird nur sie neu gezeichnet.",
            "it-IT": "I video scorrono senza scatti. Cambi una scena e si ridisegna solo quella.",
            "pt-BR": "Seus vídeos rodam sem travar. Mude uma cena e só ela é redesenhada.",
            "id-ID": "Video diputar tanpa tersendat. Ubah satu adegan, hanya itu yang digambar ulang.",
            "ja-JP": "動画がカクつかず再生。変えたカットだけを描き直します。",
            "ko-KR": "영상이 끊김 없이 재생됩니다. 바꾼 장면만 다시 그립니다.",
            "hi-IN": "वीडियो बिना अटके चलते हैं। जो शॉट बदलें, बस वही दोबारा बनता है।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "code",
                "label": {
                  "en-US": "Drawing shot 3",
                  "es-ES": "Dibujo el plano 3",
                  "fr-FR": "Dessin du plan 3",
                  "de-DE": "Zeichne Szene 3",
                  "it-IT": "Disegno scena 3",
                  "pt-BR": "Desenho cena 3",
                  "id-ID": "Gambar adegan 3",
                  "ja-JP": "カット3を描画中",
                  "ko-KR": "장면 3 그리는 중",
                  "hi-IN": "शॉट 3 बन रहा है"
                }
              },
              {
                "pose": "celebrate",
                "label": {
                  "en-US": "30 / 30 fps",
                  "es-ES": "30 / 30 fps",
                  "fr-FR": "30 / 30 fps",
                  "de-DE": "30 / 30 fps",
                  "it-IT": "30 / 30 fps",
                  "pt-BR": "30 / 30 fps",
                  "id-ID": "30 / 30 fps",
                  "ja-JP": "30 / 30 fps",
                  "ko-KR": "30 / 30 fps",
                  "hi-IN": "30 / 30 fps"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "One panel, not the app",
            "es-ES": "Falla un panel, no la app",
            "fr-FR": "Un panneau, pas l'appli",
            "de-DE": "Nur das Panel fällt aus",
            "it-IT": "Un pannello, non l'app",
            "pt-BR": "Só o painel, não o app",
            "id-ID": "Hanya panelnya saja",
            "ja-JP": "止まるのはパネルだけ",
            "ko-KR": "앱이 아닌 패널만",
            "hi-IN": "रुके पैनल, ऐप नहीं"
          },
          "desc": {
            "en-US": "If a side panel breaks, the chat goes on and you can try the panel again.",
            "es-ES": "Si un panel lateral falla, el chat sigue y puedes reintentar el panel.",
            "fr-FR": "Si un panneau latéral échoue, le chat continue et vous pouvez le relancer.",
            "de-DE": "Fällt ein Seitenpanel aus, läuft der Chat weiter. Starte es einfach neu.",
            "it-IT": "Se un pannello laterale si blocca, la chat continua e puoi riprovare.",
            "pt-BR": "Se um painel lateral falhar, o chat continua e você pode tentar de novo.",
            "id-ID": "Jika panel samping gagal, chat tetap jalan dan Anda bisa mencoba lagi.",
            "ja-JP": "横のパネルが止まってもチャットは続き、やり直せます。",
            "ko-KR": "옆 패널에 오류가 나도 채팅은 계속되고 다시 시도할 수 있습니다.",
            "hi-IN": "साइड पैनल रुके तो भी चैट चलती है, और पैनल फिर से खोल सकते हैं।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "surprised",
                "label": {
                  "en-US": "A panel failed",
                  "es-ES": "Falló un panel",
                  "fr-FR": "Panneau en panne",
                  "de-DE": "Panel defekt",
                  "it-IT": "Pannello bloccato",
                  "pt-BR": "Um painel falhou",
                  "id-ID": "Panel gagal",
                  "ja-JP": "パネルでエラー",
                  "ko-KR": "패널 오류",
                  "hi-IN": "पैनल रुका"
                }
              },
              {
                "pose": "wave",
                "label": {
                  "en-US": "The chat goes on",
                  "es-ES": "El chat sigue",
                  "fr-FR": "Le chat continue",
                  "de-DE": "Chat läuft weiter",
                  "it-IT": "La chat continua",
                  "pt-BR": "O chat continua",
                  "id-ID": "Chat tetap jalan",
                  "ja-JP": "チャットは継続",
                  "ko-KR": "채팅은 계속",
                  "hi-IN": "चैट जारी है"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Your passwords, safe",
            "es-ES": "Tus contraseñas, a salvo",
            "fr-FR": "Mots de passe protégés",
            "de-DE": "Passwörter geschützt",
            "it-IT": "Password al sicuro",
            "pt-BR": "Senhas protegidas",
            "id-ID": "Kata sandi aman",
            "ja-JP": "パスワードを守る",
            "ko-KR": "비밀번호 보호",
            "hi-IN": "पासवर्ड सुरक्षित"
          },
          "desc": {
            "en-US": "With a password filled in on a page, the agent asks before running code there.",
            "es-ES": "Con una contraseña en la página, el agente pregunta antes de ejecutar código.",
            "fr-FR": "Si un mot de passe est saisi, l'agent demande avant d'exécuter du code.",
            "de-DE": "Steht ein Passwort auf der Seite, fragt der Agent, bevor er Code ausführt.",
            "it-IT": "Se nella pagina c'è una password, l'agente chiede prima di eseguire codice.",
            "pt-BR": "Com uma senha preenchida na página, o agente pergunta antes de rodar código.",
            "id-ID": "Jika ada kata sandi terisi di halaman, agen bertanya dulu.",
            "ja-JP": "入力済みのパスワードがあるページでは、実行前に確認します。",
            "ko-KR": "비밀번호가 입력된 페이지에서는 코드 실행 전에 묻습니다.",
            "hi-IN": "पेज पर पासवर्ड भरा हो तो एजेंट कोड चलाने से पहले पूछता है।"
          },
          "scene": {
            "kind": "browser",
            "url": "app.example.com/login",
            "element": {
              "en-US": "Sign in",
              "es-ES": "Entrar",
              "fr-FR": "Connexion",
              "de-DE": "Anmelden",
              "it-IT": "Accedi",
              "pt-BR": "Entrar",
              "id-ID": "Masuk",
              "ja-JP": "ログイン",
              "ko-KR": "로그인",
              "hi-IN": "साइन इन"
            },
            "selector": "input.password"
          }
        },
        {
          "title": {
            "en-US": "Stay signed in",
            "es-ES": "Sin volver a entrar",
            "fr-FR": "Restez connecté",
            "de-DE": "Angemeldet bleiben",
            "it-IT": "Resti connesso",
            "pt-BR": "Continue conectado",
            "id-ID": "Tetap masuk",
            "ja-JP": "ログインしたまま",
            "ko-KR": "로그인 유지",
            "hi-IN": "साइन इन बने रहें"
          },
          "desc": {
            "en-US": "Your session renews itself while you use Nyxs. If it ends, a notice tells you.",
            "es-ES": "Tu sesión se renueva mientras usas Nyxs. Si termina, un aviso te lo dice.",
            "fr-FR": "Votre session se renouvelle à l'usage. Si elle expire, un avis vous prévient.",
            "de-DE": "Deine Anmeldung erneuert sich von selbst. Endet sie, sagt es dir ein Hinweis.",
            "it-IT": "La sessione si rinnova mentre usi Nyxs. Se scade, un avviso te lo dice.",
            "pt-BR": "Sua sessão se renova com o uso. Se acabar, você recebe um aviso.",
            "id-ID": "Sesi diperbarui selama Anda memakai Nyxs. Jika berakhir, ada pemberitahuan.",
            "ja-JP": "使っている間に自動で更新。切れたときはお知らせします。",
            "ko-KR": "사용하는 동안 자동으로 갱신되고, 끝나면 알려 줍니다.",
            "hi-IN": "इस्तेमाल के दौरान सत्र खुद नया होता है। खत्म हो तो सूचना मिलती है।"
          },
          "scene": {
            "kind": "icon",
            "icon": "refresh"
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Und außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "そのほか",
            "ko-KR": "그 밖에도",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "Fixes that make every day steadier.",
            "es-ES": "Arreglos que hacen el día a día más estable.",
            "fr-FR": "Des corrections pour un quotidien plus stable.",
            "de-DE": "Korrekturen für einen stabileren Alltag.",
            "it-IT": "Correzioni per giornate più stabili.",
            "pt-BR": "Correções para um dia a dia mais estável.",
            "id-ID": "Perbaikan agar pemakaian lebih stabil.",
            "ja-JP": "毎日がもっと安定する修正です。",
            "ko-KR": "매일 더 안정적으로 쓰도록 고쳤습니다.",
            "hi-IN": "रोज़ का काम और स्थिर बनाने वाले सुधार।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "fixed",
                "text": {
                  "en-US": "Changes shows every file of a large diff.",
                  "es-ES": "Cambios enseña todos los archivos de un diff grande.",
                  "fr-FR": "Modifications affiche tous les fichiers d'un gros diff.",
                  "de-DE": "Änderungen zeigt alle Dateien eines großen Diffs.",
                  "it-IT": "Modifiche mostra tutti i file di un diff grande.",
                  "pt-BR": "Alterações mostra todos os arquivos de um diff grande.",
                  "id-ID": "Perubahan menampilkan semua file dari diff besar.",
                  "ja-JP": "大きな差分でも全ファイルを表示。",
                  "ko-KR": "큰 diff도 모든 파일을 보여 줍니다.",
                  "hi-IN": "बड़े diff की हर फ़ाइल दिखती है।"
                }
              },
              {
                "tag": "improved",
                "text": {
                  "en-US": "Search looks inside build and dist.",
                  "es-ES": "La búsqueda mira dentro de build y dist.",
                  "fr-FR": "La recherche regarde dans build et dist.",
                  "de-DE": "Die Suche schaut auch in build und dist.",
                  "it-IT": "La ricerca guarda dentro build e dist.",
                  "pt-BR": "A busca olha dentro de build e dist.",
                  "id-ID": "Pencarian melihat isi build dan dist.",
                  "ja-JP": "build や dist の中も検索します。",
                  "ko-KR": "build와 dist 안도 검색합니다.",
                  "hi-IN": "खोज build और dist के अंदर भी देखती है।"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.8.102",
    "date": "December 13, 2026",
    "added": [
      "Each project has a room in the side panel where its sessions write to each other and to you. Mention one with @ and it answers between two steps of its work, without stopping.",
      "Click a pending task in the sidebar to read it whole. Then do it in the open session, start a new one, or ask whether it's still needed. Tasks an agent finds done leave the list by themselves.",
      "Nyxs opens with a new animation: a drop of ink that becomes its name.",
      "A notice tells you when a scheduled task couldn't open its folder."
    ],
    "improved": [
      "Your rules that forbid commands now hold Claude Code, Codex and Grok too, even with Skip permissions, and look inside the scripts a command runs.",
      "Scheduled tasks and reminders no longer run twice or get missed with the window hidden, after a reload or with two copies of Nyxs open.",
      "Every conversation that changes is saved, also one you left while its reply was being written.",
      "Nyxs uses far less CPU with several agents at work in a Git project.",
      "The keys and sign-ins of your connectors and YouTube are kept in your system's keychain and no longer pass through the window.",
      "Code help works in projects with TypeScript 7.",
      "The window always opens centered and at the same size, and stays resizable.",
      "In a narrow chat, the buttons under the message box turn into icons instead of overlapping.",
      "Copying a design as SVG keeps its gradients and pictures."
    ],
    "fixed": [
      "Two Claude Code processes could work on the same session at once, repeating steps and splitting the conversation.",
      "Messages that arrived from another computer or window while a reply was being written could be lost if Nyxs closed right then.",
      "In designs, rotated shapes were drawn at twice their angle, and pictures exported from a short page lost part of their background.",
      "The message box came out very tall when Nyxs loaded minimized.",
      "Agents were told tomorrow's date in the evening."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "A room for your project",
            "es-ES": "Una sala por proyecto",
            "fr-FR": "Un salon par projet",
            "de-DE": "Ein Raum pro Projekt",
            "it-IT": "Una stanza per progetto",
            "pt-BR": "Uma sala por projeto",
            "id-ID": "Ruang untuk tiap proyek",
            "ja-JP": "プロジェクトごとのルーム",
            "ko-KR": "프로젝트마다 방 하나",
            "hi-IN": "हर प्रोजेक्ट का रूम"
          },
          "desc": {
            "en-US": "Your sessions talk to each other and to you. Call one with @.",
            "es-ES": "Tus sesiones hablan entre ellas y contigo. Llama a una con @.",
            "fr-FR": "Vos sessions se parlent et vous parlent. Appelez-en une avec @.",
            "de-DE": "Deine Sitzungen reden miteinander und mit dir. Ruf eine mit @.",
            "it-IT": "Le sessioni parlano tra loro e con te. Chiamane una con @.",
            "pt-BR": "Suas sessões conversam entre si e com você. Chame uma com @.",
            "id-ID": "Sesi Anda saling berbicara dan dengan Anda. Panggil dengan @.",
            "ja-JP": "セッション同士やあなたと会話。@で呼び出せます。",
            "ko-KR": "세션끼리, 그리고 나와 대화합니다. @로 부르세요.",
            "hi-IN": "सत्र आपस में और आपसे बात करते हैं। @ से बुलाएँ।"
          },
          "scene": {
            "kind": "reactions",
            "steps": [
              {
                "pose": "think",
                "text": {
                  "en-US": "@api is it ready?",
                  "es-ES": "@api ¿ya está?",
                  "fr-FR": "@api c'est prêt ?",
                  "de-DE": "@api bist du fertig?",
                  "it-IT": "@api è pronto?",
                  "pt-BR": "@api já acabou?",
                  "id-ID": "@api sudah siap?",
                  "ja-JP": "@api 終わった?",
                  "ko-KR": "@api 다 됐어?",
                  "hi-IN": "@api हो गया?"
                }
              },
              {
                "pose": "celebrate",
                "text": {
                  "en-US": "@all ship it!",
                  "es-ES": "@todas ¡a subirlo!",
                  "fr-FR": "@tous on livre !",
                  "de-DE": "@alle raus damit!",
                  "it-IT": "@tutte si parte!",
                  "pt-BR": "@todas pode subir!",
                  "id-ID": "@semua rilis!",
                  "ja-JP": "@全員 公開!",
                  "ko-KR": "@모두 배포!",
                  "hi-IN": "@सब भेजो!"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Pending tasks, in full",
            "es-ES": "Tareas pendientes enteras",
            "fr-FR": "Tâches en attente, en entier",
            "de-DE": "Offene Aufgaben im Ganzen",
            "it-IT": "Attività in sospeso intere",
            "pt-BR": "Tarefas pendentes inteiras",
            "id-ID": "Tugas tertunda, lengkap",
            "ja-JP": "保留タスクを全文表示",
            "ko-KR": "대기 작업을 전부 보기",
            "hi-IN": "बाकी काम, पूरा पढ़ें"
          },
          "desc": {
            "en-US": "Read a task whole and do it right here, or check if it's still needed.",
            "es-ES": "Lee la tarea entera y hazla aquí mismo, o comprueba si aún falta.",
            "fr-FR": "Lisez-la en entier et faites-la ici, ou vérifiez si elle reste à faire.",
            "de-DE": "Lies sie ganz und erledige sie hier, oder prüfe, ob sie noch offen ist.",
            "it-IT": "Leggila intera e falla qui, o controlla se serve ancora.",
            "pt-BR": "Leia a tarefa inteira e faça aqui, ou veja se ainda falta.",
            "id-ID": "Baca lengkap dan kerjakan di sini, atau cek apakah masih perlu.",
            "ja-JP": "全文を読んでその場で実行。まだ必要かも確認できます。",
            "ko-KR": "전부 읽고 바로 여기서 하거나, 아직 필요한지 확인하세요.",
            "hi-IN": "पूरा काम पढ़ें और यहीं करें, या देखें कि बाकी है या नहीं।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "search",
                "label": {
                  "en-US": "Reading the task",
                  "es-ES": "Lee la tarea",
                  "fr-FR": "Lit la tâche",
                  "de-DE": "Liest Aufgabe",
                  "it-IT": "Legge l'attività",
                  "pt-BR": "Lendo a tarefa",
                  "id-ID": "Membaca tugas",
                  "ja-JP": "タスクを確認",
                  "ko-KR": "작업 읽는 중",
                  "hi-IN": "काम पढ़ना"
                }
              },
              {
                "pose": "code",
                "label": {
                  "en-US": "Doing it here",
                  "es-ES": "La hace aquí",
                  "fr-FR": "La fait ici",
                  "de-DE": "Erledigt sie",
                  "it-IT": "La fa qui",
                  "pt-BR": "Fazendo aqui",
                  "id-ID": "Dikerjakan",
                  "ja-JP": "ここで実行",
                  "ko-KR": "여기서 하는 중",
                  "hi-IN": "यहीं करना"
                }
              },
              {
                "pose": "celebrate",
                "label": {
                  "en-US": "Off the list",
                  "es-ES": "Fuera de la lista",
                  "fr-FR": "Tâche finie",
                  "de-DE": "Abgehakt",
                  "it-IT": "Fatta",
                  "pt-BR": "Concluída",
                  "id-ID": "Selesai",
                  "ja-JP": "完了",
                  "ko-KR": "목록에서 빠짐",
                  "hi-IN": "पूरा हुआ"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Rules for every agent",
            "es-ES": "Reglas para cada agente",
            "fr-FR": "Des règles pour tous",
            "de-DE": "Regeln für alle Agenten",
            "it-IT": "Regole per ogni agente",
            "pt-BR": "Regras para todo agente",
            "id-ID": "Aturan untuk semua agen",
            "ja-JP": "全エージェントにルール",
            "ko-KR": "모든 에이전트에 규칙",
            "hi-IN": "हर एजेंट पर नियम"
          },
          "desc": {
            "en-US": "What you forbid, Claude Code, Codex and Grok can't run, not even from a script.",
            "es-ES": "Lo que prohíbes no lo ejecutan Claude Code, Codex ni Grok, ni desde un script.",
            "fr-FR": "Ce que vous interdisez, Claude Code, Codex et Grok ne le lancent plus.",
            "de-DE": "Was du verbietest, führen Claude Code, Codex und Grok nicht mehr aus.",
            "it-IT": "Ciò che vieti non lo eseguono più Claude Code, Codex e Grok.",
            "pt-BR": "O que você proíbe, Claude Code, Codex e Grok não executam.",
            "id-ID": "Yang Anda larang tidak dijalankan Claude Code, Codex, dan Grok.",
            "ja-JP": "禁止したコマンドはClaude Code、Codex、Grokも実行できません。",
            "ko-KR": "금지한 명령은 Claude Code, Codex, Grok도 실행하지 못합니다.",
            "hi-IN": "जो आप रोकें, वह Claude Code, Codex और Grok भी नहीं चलाते।"
          },
          "scene": {
            "kind": "terminal",
            "lines": [
              {
                "kind": "cmd",
                "text": "./deploy.sh"
              },
              {
                "kind": "out",
                "text": "runs: git push --force"
              },
              {
                "kind": "out",
                "text": "denied by your rule"
              },
              {
                "kind": "ok",
                "text": "nothing was run"
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Und außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "そのほか",
            "ko-KR": "그 밖에도",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "Steadier scheduled tasks, safer saving and a new opening.",
            "es-ES": "Tareas programadas más fiables, guardado más seguro y otro inicio.",
            "fr-FR": "Tâches planifiées plus fiables, sauvegarde plus sûre, nouvelle ouverture.",
            "de-DE": "Zuverlässigere geplante Aufgaben, sichereres Speichern, neuer Start.",
            "it-IT": "Attività pianificate più affidabili, salvataggio più sicuro, nuovo avvio.",
            "pt-BR": "Tarefas agendadas mais confiáveis, salvamento mais seguro, nova abertura.",
            "id-ID": "Tugas terjadwal lebih andal, simpan lebih aman, pembuka baru.",
            "ja-JP": "予約タスクと保存がより確実に。起動画面も新しく。",
            "ko-KR": "예약 작업과 저장이 더 안정적으로. 새 시작 화면도.",
            "hi-IN": "तय काम और सेव अब ज़्यादा भरोसेमंद, और नई शुरुआत।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "improved",
                "text": {
                  "en-US": "Far less CPU with several agents at work",
                  "es-ES": "Mucha menos CPU con varios agentes trabajando",
                  "fr-FR": "Bien moins de CPU avec plusieurs agents",
                  "de-DE": "Viel weniger CPU mit mehreren Agenten",
                  "it-IT": "Molta meno CPU con più agenti al lavoro",
                  "pt-BR": "Bem menos CPU com vários agentes",
                  "id-ID": "CPU jauh lebih hemat dengan banyak agen",
                  "ja-JP": "複数エージェントでもCPUを大幅に節約",
                  "ko-KR": "여러 에이전트에도 CPU를 훨씬 덜 사용",
                  "hi-IN": "कई एजेंट के साथ भी बहुत कम CPU"
                }
              },
              {
                "tag": "fixed",
                "text": {
                  "en-US": "Rotated shapes in designs show their real angle",
                  "es-ES": "Las figuras giradas se ven con su ángulo real",
                  "fr-FR": "Les formes pivotées ont leur vrai angle",
                  "de-DE": "Gedrehte Formen zeigen ihren echten Winkel",
                  "it-IT": "Le forme ruotate mostrano il loro vero angolo",
                  "pt-BR": "Formas giradas mostram o ângulo real",
                  "id-ID": "Bentuk yang diputar tampil dengan sudut asli",
                  "ja-JP": "回転した図形が正しい角度で表示",
                  "ko-KR": "회전한 도형이 실제 각도로 표시",
                  "hi-IN": "घुमाई गई आकृतियाँ सही कोण पर"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.8.101",
    "date": "December 12, 2026",
    "added": [
      "Every agent now keeps the same notes about your project. Built-in models, Codex, Grok, Cursor and the others read and save the ones Claude Code already kept.",
      "When an agent saves, changes or removes a note, the chat shows it on one line, where you can open the note or undo the change.",
      "The agent can look through the history of your other recent projects when you mention work done elsewhere."
    ],
    "improved": [
      "Nyxs uses far less CPU while an agent works, above all on high refresh rate screens and with an animated theme.",
      "Videos with 3D scenes render faster and no longer fill the computer's memory.",
      "The video editor frees its player's memory after five minutes out of sight and loads it again when you come back.",
      "Connected tools take up less of each conversation's context."
    ],
    "fixed": [
      "Menus in Settings have the dialog's color again instead of the theme's."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Notes every agent shares",
            "es-ES": "Notas para cada agente",
            "fr-FR": "Des notes pour tous",
            "de-DE": "Notizen für alle Agenten",
            "it-IT": "Note per ogni agente",
            "pt-BR": "Notas para todo agente",
            "id-ID": "Catatan untuk semua agen",
            "ja-JP": "全エージェント共有のメモ",
            "ko-KR": "모든 에이전트의 메모",
            "hi-IN": "हर एजेंट के लिए नोट्स"
          },
          "desc": {
            "en-US": "Every agent remembers your project. Undo any note from the chat.",
            "es-ES": "Todos los agentes recuerdan tu proyecto. Deshaz notas desde el chat.",
            "fr-FR": "Chaque agent se souvient du projet. Annulez une note dans le chat.",
            "de-DE": "Alle Agenten merken sich dein Projekt. Notizen im Chat widerrufbar.",
            "it-IT": "Ogni agente ricorda il progetto. Annulla le note dalla chat.",
            "pt-BR": "Todo agente lembra do seu projeto. Desfaça notas no chat.",
            "id-ID": "Semua agen mengingat proyek Anda. Urungkan catatan dari chat.",
            "ja-JP": "どのエージェントもプロジェクトを記憶。メモはチャットで取り消せます。",
            "ko-KR": "모든 에이전트가 프로젝트를 기억합니다. 메모는 채팅에서 취소하세요.",
            "hi-IN": "हर एजेंट आपका प्रोजेक्ट याद रखता है। नोट चैट से वापस लें।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "search",
                "label": {
                  "en-US": "Reading notes",
                  "es-ES": "Leyendo notas",
                  "fr-FR": "Lit les notes",
                  "de-DE": "Liest Notizen",
                  "it-IT": "Legge le note",
                  "pt-BR": "Lendo notas",
                  "id-ID": "Baca catatan",
                  "ja-JP": "メモを確認",
                  "ko-KR": "메모 읽는 중",
                  "hi-IN": "नोट पढ़ना"
                }
              },
              {
                "pose": "code",
                "label": {
                  "en-US": "Saving a note",
                  "es-ES": "Guarda una nota",
                  "fr-FR": "Note en cours",
                  "de-DE": "Speichert Notiz",
                  "it-IT": "Salva una nota",
                  "pt-BR": "Salvando nota",
                  "id-ID": "Simpan catatan",
                  "ja-JP": "メモを保存",
                  "ko-KR": "메모 저장 중",
                  "hi-IN": "नोट सहेजना"
                }
              },
              {
                "pose": "celebrate",
                "label": {
                  "en-US": "Remembered",
                  "es-ES": "Recordado",
                  "fr-FR": "C’est retenu",
                  "de-DE": "Gemerkt",
                  "it-IT": "Ricordato",
                  "pt-BR": "Lembrado",
                  "id-ID": "Diingat",
                  "ja-JP": "覚えました",
                  "ko-KR": "기억했어요",
                  "hi-IN": "याद रहा"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "A much lighter Nyxs",
            "es-ES": "Nyxs, mucho más ligero",
            "fr-FR": "Nyxs bien plus léger",
            "de-DE": "Nyxs ist viel leichter",
            "it-IT": "Nyxs molto più leggero",
            "pt-BR": "Nyxs bem mais leve",
            "id-ID": "Nyxs jauh lebih ringan",
            "ja-JP": "Nyxsがぐっと軽く",
            "ko-KR": "훨씬 가벼워진 Nyxs",
            "hi-IN": "बहुत हल्का Nyxs"
          },
          "desc": {
            "en-US": "Far less CPU while an agent works, above all on fast screens.",
            "es-ES": "Mucha menos CPU mientras trabaja un agente, sobre todo en pantallas rápidas.",
            "fr-FR": "Bien moins de CPU quand un agent travaille, surtout sur écran rapide.",
            "de-DE": "Viel weniger CPU, während ein Agent arbeitet, vor allem bei hoher Hz-Zahl.",
            "it-IT": "Molta meno CPU mentre un agente lavora, soprattutto su schermi veloci.",
            "pt-BR": "Bem menos CPU enquanto um agente trabalha, ainda mais em telas rápidas.",
            "id-ID": "CPU jauh lebih hemat saat agen bekerja, terutama di layar cepat.",
            "ja-JP": "作業中のCPU使用量を大幅に削減。高速な画面ほど効果的です。",
            "ko-KR": "에이전트 작업 중 CPU를 훨씬 덜 씁니다. 고주사율 화면에서 특히요.",
            "hi-IN": "एजेंट के काम में CPU बहुत कम लगता है, खासकर तेज़ स्क्रीन पर।"
          },
          "scene": {
            "kind": "icon",
            "icon": "gauge"
          }
        },
        {
          "title": {
            "en-US": "Faster 3D renders",
            "es-ES": "Renders 3D más rápidos",
            "fr-FR": "Rendus 3D plus rapides",
            "de-DE": "Schnellere 3D-Videos",
            "it-IT": "Render 3D più veloci",
            "pt-BR": "Renders 3D mais rápidos",
            "id-ID": "Render 3D lebih cepat",
            "ja-JP": "3Dレンダリングが高速に",
            "ko-KR": "더 빠른 3D 렌더링",
            "hi-IN": "तेज़ 3D रेंडर"
          },
          "desc": {
            "en-US": "3D videos finish sooner and leave memory for the rest of your PC.",
            "es-ES": "Los videos 3D acaban antes y dejan memoria para el resto del equipo.",
            "fr-FR": "Les vidéos 3D finissent plus tôt et laissent de la mémoire au PC.",
            "de-DE": "3D-Videos sind eher fertig und lassen dem PC genug Speicher.",
            "it-IT": "I video 3D finiscono prima e lasciano memoria al resto del PC.",
            "pt-BR": "Vídeos 3D terminam antes e deixam memória para o resto do PC.",
            "id-ID": "Video 3D selesai lebih cepat dan menyisakan memori untuk PC Anda.",
            "ja-JP": "3D動画が早く完成し、PCのメモリにも余裕が残ります。",
            "ko-KR": "3D 영상이 더 빨리 끝나고 PC 메모리도 여유가 남습니다.",
            "hi-IN": "3D वीडियो जल्दी पूरे होते हैं और PC की मेमोरी भी बचती है।"
          },
          "scene": {
            "kind": "terminal",
            "lines": [
              {
                "kind": "out",
                "text": "240 frames in 3D"
              },
              {
                "kind": "out",
                "text": "before: 147 s"
              },
              {
                "kind": "out",
                "text": "now: 58 s"
              },
              {
                "kind": "ok",
                "text": "video.mp4 saved"
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "ほかにも",
            "ko-KR": "그리고",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "Two more changes you'll notice.",
            "es-ES": "Dos cambios más que notarás.",
            "fr-FR": "Deux autres changements visibles.",
            "de-DE": "Zwei weitere Änderungen.",
            "it-IT": "Altre due novità.",
            "pt-BR": "Mais duas mudanças.",
            "id-ID": "Dua perubahan lainnya.",
            "ja-JP": "さらに2つの変更です。",
            "ko-KR": "두 가지가 더 달라졌습니다.",
            "hi-IN": "दो और बदलाव।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "new",
                "text": {
                  "en-US": "The agent can search your other projects",
                  "es-ES": "El agente puede buscar en tus otros proyectos",
                  "fr-FR": "L’agent peut chercher dans vos autres projets",
                  "de-DE": "Der Agent kann deine anderen Projekte durchsuchen",
                  "it-IT": "L’agente può cercare negli altri tuoi progetti",
                  "pt-BR": "O agente pode buscar nos seus outros projetos",
                  "id-ID": "Agen bisa mencari di proyek Anda yang lain",
                  "ja-JP": "他のプロジェクトの履歴も検索できます",
                  "ko-KR": "다른 프로젝트 기록도 검색합니다",
                  "hi-IN": "एजेंट आपके दूसरे प्रोजेक्ट में भी खोज सकता है"
                }
              },
              {
                "tag": "fixed",
                "text": {
                  "en-US": "Menus in Settings match the dialog's color",
                  "es-ES": "Los menús de Ajustes tienen el color del diálogo",
                  "fr-FR": "Les menus des réglages ont la couleur de la fenêtre",
                  "de-DE": "Menüs in den Einstellungen passen zum Dialog",
                  "it-IT": "I menu delle impostazioni hanno il colore giusto",
                  "pt-BR": "Os menus dos ajustes têm a cor da janela",
                  "id-ID": "Menu di Pengaturan sewarna dengan dialognya",
                  "ja-JP": "設定のメニューがダイアログと同じ色に",
                  "ko-KR": "설정 메뉴가 대화상자 색과 같아졌습니다",
                  "hi-IN": "सेटिंग्स के मेन्यू अब डायलॉग के रंग में"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.8.100",
    "date": "December 12, 2026",
    "added": [
      "Renders shows when a video is still getting ready, such as while the graphics card is being prepared, and for how long, instead of a count stuck at 0."
    ],
    "improved": [
      "When a scene's 3D effects freeze the window, the agent that made them is told for how long, so it can make them lighter."
    ],
    "fixed": [
      "Videos with heavy 3D effects get more time to render, and another try drawing one frame at a time, instead of failing while the graphics card gets ready.",
      "The agent can add its own scenes to a video again: valid ones were being rejected.",
      "Updating the graphics driver on Windows with Nyxs open is no longer reported as an error in Nyxs."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Renders you can follow",
            "es-ES": "Sigue cada render",
            "fr-FR": "Suivez chaque rendu",
            "de-DE": "Renderings im Blick",
            "it-IT": "Segui ogni render",
            "pt-BR": "Acompanhe cada render",
            "id-ID": "Pantau setiap render",
            "ja-JP": "レンダリングが見える",
            "ko-KR": "렌더링을 한눈에",
            "hi-IN": "हर रेंडर पर नज़र"
          },
          "desc": {
            "en-US": "Renders says when a video is still getting ready, and for how long.",
            "es-ES": "Renders dice cuándo un video aún se prepara y cuánto tiempo lleva.",
            "fr-FR": "Rendus indique quand une vidéo se prépare encore, et depuis quand.",
            "de-DE": "Renderings zeigt, ob ein Video noch vorbereitet wird und wie lange.",
            "it-IT": "Render dice se un video è ancora in preparazione e da quanto.",
            "pt-BR": "Renderizações mostra se um vídeo ainda se prepara e há quanto tempo.",
            "id-ID": "Render menunjukkan video yang masih disiapkan dan sudah berapa lama.",
            "ja-JP": "動画の準備中と、その経過時間が表示されます。",
            "ko-KR": "영상이 준비 중인지, 얼마나 지났는지 알려 줍니다.",
            "hi-IN": "बताता है कि वीडियो अभी तैयार हो रहा है और कितनी देर से।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "think",
                "label": {
                  "en-US": "Preparing…",
                  "es-ES": "Preparando…",
                  "fr-FR": "Préparation…",
                  "de-DE": "Vorbereitung…",
                  "it-IT": "Preparazione…",
                  "pt-BR": "Preparando…",
                  "id-ID": "Menyiapkan…",
                  "ja-JP": "準備中…",
                  "ko-KR": "준비 중…",
                  "hi-IN": "तैयारी…"
                }
              },
              {
                "pose": "code",
                "label": {
                  "en-US": "Rendering…",
                  "es-ES": "Renderizando…",
                  "fr-FR": "Rendu…",
                  "de-DE": "Rendern…",
                  "it-IT": "Rendering…",
                  "pt-BR": "Renderizando…",
                  "id-ID": "Merender…",
                  "ja-JP": "レンダリング中…",
                  "ko-KR": "렌더링 중…",
                  "hi-IN": "रेंडर…"
                }
              },
              {
                "pose": "celebrate",
                "label": {
                  "en-US": "Video ready",
                  "es-ES": "Video listo",
                  "fr-FR": "Vidéo prête",
                  "de-DE": "Video fertig",
                  "it-IT": "Video pronto",
                  "pt-BR": "Vídeo pronto",
                  "id-ID": "Video siap",
                  "ja-JP": "動画が完成",
                  "ko-KR": "영상 완성",
                  "hi-IN": "वीडियो तैयार"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Heavy 3D gets finished",
            "es-ES": "El 3D pesado termina",
            "fr-FR": "La 3D lourde aboutit",
            "de-DE": "Schweres 3D wird fertig",
            "it-IT": "Il 3D pesante arriva",
            "pt-BR": "3D pesado até o fim",
            "id-ID": "3D berat pun selesai",
            "ja-JP": "重い3Dも最後まで",
            "ko-KR": "무거운 3D도 끝까지",
            "hi-IN": "भारी 3D भी पूरा"
          },
          "desc": {
            "en-US": "Renders wait longer for your graphics card, then try again.",
            "es-ES": "Los renders esperan más a tu tarjeta gráfica y lo intentan otra vez.",
            "fr-FR": "Les rendus attendent plus votre carte graphique, puis réessaient.",
            "de-DE": "Renderings warten länger auf die Grafikkarte und versuchen es erneut.",
            "it-IT": "I render aspettano di più la scheda grafica, poi riprovano.",
            "pt-BR": "Os renders esperam mais pela placa de vídeo e tentam de novo.",
            "id-ID": "Render menunggu kartu grafis lebih lama, lalu mencoba lagi.",
            "ja-JP": "グラフィックカードを長めに待ち、もう一度試します。",
            "ko-KR": "그래픽 카드를 더 오래 기다리고 다시 시도합니다.",
            "hi-IN": "रेंडर ग्राफ़िक्स कार्ड का ज़्यादा इंतज़ार कर फिर कोशिश करते हैं।"
          },
          "scene": {
            "kind": "terminal",
            "lines": [
              {
                "kind": "out",
                "text": "preparing graphics card"
              },
              {
                "kind": "out",
                "text": "one frame at a time"
              },
              {
                "kind": "out",
                "text": "900/900 frames"
              },
              {
                "kind": "ok",
                "text": "video.mp4 saved"
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Lighter effects",
            "es-ES": "Efectos más ligeros",
            "fr-FR": "Effets plus légers",
            "de-DE": "Leichtere Effekte",
            "it-IT": "Effetti più leggeri",
            "pt-BR": "Efeitos mais leves",
            "id-ID": "Efek lebih ringan",
            "ja-JP": "エフェクトを軽く",
            "ko-KR": "더 가벼운 효과",
            "hi-IN": "हल्के इफ़ेक्ट"
          },
          "desc": {
            "en-US": "The agent is told when its 3D effects freeze the window.",
            "es-ES": "El agente se entera si sus efectos 3D congelan la ventana.",
            "fr-FR": "L’agent est averti si ses effets 3D figent la fenêtre.",
            "de-DE": "Der Agent erfährt, wenn seine 3D-Effekte das Fenster einfrieren.",
            "it-IT": "L’agente viene avvisato se i suoi effetti 3D bloccano la finestra.",
            "pt-BR": "O agente é avisado se seus efeitos 3D travam a janela.",
            "id-ID": "Agen diberi tahu jika efek 3D-nya membekukan jendela.",
            "ja-JP": "3Dエフェクトで画面が固まると、エージェントに伝わります。",
            "ko-KR": "3D 효과로 창이 멈추면 에이전트에게 알려 줍니다.",
            "hi-IN": "3D इफ़ेक्ट से विंडो अटके तो एजेंट को पता चलता है।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "surprised",
                "label": {
                  "en-US": "Too heavy",
                  "es-ES": "Muy pesado",
                  "fr-FR": "Trop lourd",
                  "de-DE": "Zu schwer",
                  "it-IT": "Troppo pesante",
                  "pt-BR": "Pesado demais",
                  "id-ID": "Terlalu berat",
                  "ja-JP": "重すぎる",
                  "ko-KR": "너무 무거움",
                  "hi-IN": "बहुत भारी"
                }
              },
              {
                "pose": "code",
                "label": {
                  "en-US": "Trimming it",
                  "es-ES": "Aligerando",
                  "fr-FR": "J’allège",
                  "de-DE": "Wird leichter",
                  "it-IT": "Alleggerisco",
                  "pt-BR": "Aliviando",
                  "id-ID": "Meringankan",
                  "ja-JP": "軽量化中",
                  "ko-KR": "줄이는 중",
                  "hi-IN": "हल्का करना"
                }
              },
              {
                "pose": "celebrate",
                "label": {
                  "en-US": "Smooth",
                  "es-ES": "Fluido",
                  "fr-FR": "Fluide",
                  "de-DE": "Flüssig",
                  "it-IT": "Fluido",
                  "pt-BR": "Fluido",
                  "id-ID": "Lancar",
                  "ja-JP": "なめらか",
                  "ko-KR": "매끄러움",
                  "hi-IN": "सहज"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "ほかにも",
            "ko-KR": "그리고",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "More fixes for videos and error reports.",
            "es-ES": "Más arreglos en videos e informes de errores.",
            "fr-FR": "D’autres corrections pour les vidéos et les rapports d’erreur.",
            "de-DE": "Weitere Korrekturen für Videos und Fehlerberichte.",
            "it-IT": "Altre correzioni per video e segnalazioni errori.",
            "pt-BR": "Mais correções em vídeos e relatórios de erros.",
            "id-ID": "Perbaikan lain untuk video dan laporan galat.",
            "ja-JP": "動画とエラーレポートの修正です。",
            "ko-KR": "영상과 오류 보고서를 더 고쳤습니다.",
            "hi-IN": "वीडियो और त्रुटि रिपोर्ट में और सुधार।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "fixed",
                "text": {
                  "en-US": "The agent can add its own scenes again",
                  "es-ES": "El agente vuelve a poder añadir sus escenas",
                  "fr-FR": "L’agent peut de nouveau ajouter ses scènes",
                  "de-DE": "Der Agent kann wieder eigene Szenen einfügen",
                  "it-IT": "L’agente può di nuovo aggiungere le sue scene",
                  "pt-BR": "O agente volta a adicionar suas próprias cenas",
                  "id-ID": "Agen bisa menambahkan adegannya lagi",
                  "ja-JP": "エージェントが自作シーンを再び追加できます",
                  "ko-KR": "에이전트가 다시 자체 장면을 추가합니다",
                  "hi-IN": "एजेंट फिर अपने सीन जोड़ सकता है"
                }
              },
              {
                "tag": "fixed",
                "text": {
                  "en-US": "Graphics driver updates aren't reported as errors",
                  "es-ES": "Actualizar el driver gráfico ya no cuenta como error",
                  "fr-FR": "Mettre à jour le pilote graphique n’est plus une erreur",
                  "de-DE": "Grafiktreiber-Updates gelten nicht mehr als Fehler",
                  "it-IT": "Aggiornare il driver grafico non è più un errore",
                  "pt-BR": "Atualizar o driver de vídeo não conta mais como erro",
                  "id-ID": "Pembaruan driver grafis tak lagi dianggap galat",
                  "ja-JP": "ドライバー更新をエラーとして報告しません",
                  "ko-KR": "그래픽 드라이버 업데이트는 오류로 보고하지 않습니다",
                  "hi-IN": "ग्राफ़िक्स ड्राइवर अपडेट अब त्रुटि नहीं गिना जाता"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.8.99",
    "date": "December 12, 2026",
    "added": [
      "Your instructions in Settings › Your Nyxs now reach every agent, Codex, Grok, Cursor and the others included, and voice calls too.",
      "Save changes and Discard buttons under your instructions, shown while they have unsaved changes.",
      "Error reports: when Nyxs freezes, crashes or fails, it sends the technical error so it can be fixed, never your chats, code or file paths. You can turn it off in Settings › Privacy."
    ],
    "improved": [
      "Your instructions can be up to 12,000 characters long, and they win over Nyxs' own tone and length.",
      "On Windows, the window stays responsive while agents run heavy builds and commands.",
      "Semantic search hides keys and passwords found in your code before sending it to be indexed."
    ],
    "fixed": [
      "Claude Code no longer loses Nyxs' guidance and your instructions when they are long.",
      "Opening Nyxs again brings back the window already open, also from the tray, instead of starting a second copy.",
      "A chat in a project on a remote machine, continued from another PC, no longer loses what was said there.",
      "Turning on a plugin and changing a setting at the same time no longer loses one of the two."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "It follows your style",
            "es-ES": "Sigue tu estilo",
            "fr-FR": "À votre façon",
            "de-DE": "Ganz nach deinem Stil",
            "it-IT": "Segue il tuo stile",
            "pt-BR": "Segue o seu estilo",
            "id-ID": "Mengikuti gayamu",
            "ja-JP": "あなたの好みどおりに",
            "ko-KR": "내 스타일 그대로",
            "hi-IN": "आपके अंदाज़ में"
          },
          "desc": {
            "en-US": "Your instructions now reach every agent whole, and voice calls too.",
            "es-ES": "Tus instrucciones llegan enteras a todos los agentes y a las llamadas.",
            "fr-FR": "Vos instructions arrivent entières à chaque agent et aux appels.",
            "de-DE": "Deine Anweisungen erreichen jeden Agenten ganz, auch in Anrufen.",
            "it-IT": "Le tue istruzioni arrivano intere a ogni agente e alle chiamate.",
            "pt-BR": "Suas instruções chegam inteiras a todos os agentes e às chamadas.",
            "id-ID": "Instruksimu sampai utuh ke semua agen, juga ke panggilan suara.",
            "ja-JP": "カスタム指示が全エージェントと音声通話に全文届きます。",
            "ko-KR": "내 지침이 모든 에이전트와 음성 통화에 온전히 전달됩니다.",
            "hi-IN": "आपके निर्देश हर एजेंट और वॉइस कॉल तक पूरे पहुँचते हैं।"
          },
          "scene": {
            "kind": "reactions",
            "steps": [
              {
                "pose": "wave",
                "text": {
                  "en-US": "talk like a friend",
                  "es-ES": "háblame como amigo",
                  "fr-FR": "parle-moi en ami",
                  "de-DE": "sprich ganz locker",
                  "it-IT": "parla da amico",
                  "pt-BR": "fale como amigo",
                  "id-ID": "santai saja, ya",
                  "ja-JP": "友達みたいに話して",
                  "ko-KR": "친구처럼 말해 줘",
                  "hi-IN": "दोस्त जैसे बोलो"
                }
              },
              {
                "pose": "celebrate",
                "text": {
                  "en-US": "with some humor",
                  "es-ES": "con algo de humor",
                  "fr-FR": "avec de l’humour",
                  "de-DE": "mit etwas Humor",
                  "it-IT": "con un po’ di humor",
                  "pt-BR": "com bom humor",
                  "id-ID": "pakai humor",
                  "ja-JP": "ユーモアも入れて",
                  "ko-KR": "유머도 섞어서",
                  "hi-IN": "थोड़ा मज़ाक भी"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Smooth under load",
            "es-ES": "Fluido con mucha carga",
            "fr-FR": "Fluide sous la charge",
            "de-DE": "Flüssig unter Last",
            "it-IT": "Fluido sotto carico",
            "pt-BR": "Fluido sob carga",
            "id-ID": "Lancar saat sibuk",
            "ja-JP": "高負荷でもなめらか",
            "ko-KR": "바쁠 때도 매끄럽게",
            "hi-IN": "भारी काम में भी सहज"
          },
          "desc": {
            "en-US": "On Windows, agents' heavy builds no longer freeze the window.",
            "es-ES": "En Windows, las compilaciones de los agentes ya no congelan la ventana.",
            "fr-FR": "Sous Windows, les builds des agents ne figent plus la fenêtre.",
            "de-DE": "Unter Windows frieren Builds der Agenten das Fenster nicht mehr ein.",
            "it-IT": "Su Windows, le build degli agenti non bloccano più la finestra.",
            "pt-BR": "No Windows, as builds dos agentes não travam mais a janela.",
            "id-ID": "Di Windows, build berat dari agen tak lagi membekukan jendela.",
            "ja-JP": "Windowsで、重いビルド中もウィンドウが固まりません。",
            "ko-KR": "Windows에서 무거운 빌드 중에도 창이 멈추지 않습니다.",
            "hi-IN": "Windows पर भारी बिल्ड से विंडो अब नहीं अटकती।"
          },
          "scene": {
            "kind": "terminal",
            "lines": [
              {
                "kind": "cmd",
                "text": "cargo build --release"
              },
              {
                "kind": "cmd",
                "text": "npm run build"
              },
              {
                "kind": "out",
                "text": "cpu 100%"
              },
              {
                "kind": "ok",
                "text": "window still smooth"
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Your keys stay private",
            "es-ES": "Tus claves, a salvo",
            "fr-FR": "Vos clés restent privées",
            "de-DE": "Schlüssel bleiben privat",
            "it-IT": "Le tue chiavi al sicuro",
            "pt-BR": "Suas chaves protegidas",
            "id-ID": "Kunci tetap rahasia",
            "ja-JP": "キーは外に出ません",
            "ko-KR": "키는 안전하게",
            "hi-IN": "आपकी कुंजियाँ सुरक्षित"
          },
          "desc": {
            "en-US": "Semantic search hides keys and passwords before sending your code.",
            "es-ES": "La búsqueda semántica oculta claves y contraseñas antes de enviar código.",
            "fr-FR": "La recherche sémantique masque clés et mots de passe avant l’envoi.",
            "de-DE": "Die semantische Suche verbirgt Schlüssel und Passwörter vor dem Senden.",
            "it-IT": "La ricerca semantica nasconde chiavi e password prima dell’invio.",
            "pt-BR": "A busca semântica oculta chaves e senhas antes de enviar o código.",
            "id-ID": "Pencarian semantik menutupi kunci dan sandi sebelum kode dikirim.",
            "ja-JP": "セマンティック検索は、送信前にキーとパスワードを隠します。",
            "ko-KR": "시맨틱 검색은 코드를 보내기 전에 키와 비밀번호를 가립니다.",
            "hi-IN": "सिमैंटिक खोज कोड भेजने से पहले कुंजियाँ और पासवर्ड छिपाती है।"
          },
          "scene": {
            "kind": "icon",
            "icon": "shield"
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "ほかにも",
            "ko-KR": "그리고",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "Chats on remote machines keep every message, also from another PC.",
            "es-ES": "Los chats en máquinas remotas guardan todo, también desde otro PC.",
            "fr-FR": "Les chats sur machines distantes gardent tout, même depuis un autre PC.",
            "de-DE": "Chats auf Remote-Rechnern behalten alles, auch von einem anderen PC.",
            "it-IT": "Le chat su macchine remote conservano tutto, anche da un altro PC.",
            "pt-BR": "Os chats em máquinas remotas guardam tudo, mesmo de outro PC.",
            "id-ID": "Chat di mesin jarak jauh tetap lengkap, juga dari PC lain.",
            "ja-JP": "リモートマシンのチャットは、別のPCからでも消えません。",
            "ko-KR": "원격 컴퓨터의 채팅은 다른 PC에서 이어도 그대로 남습니다.",
            "hi-IN": "रिमोट मशीन की चैट दूसरे PC से भी पूरी रहती है।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "fixed",
                "text": {
                  "en-US": "Opening Nyxs again brings back its window",
                  "es-ES": "Abrir Nyxs otra vez recupera su ventana",
                  "fr-FR": "Rouvrir Nyxs ramène sa fenêtre",
                  "de-DE": "Nyxs erneut öffnen holt das Fenster zurück",
                  "it-IT": "Riaprire Nyxs riporta la sua finestra",
                  "pt-BR": "Abrir o Nyxs de novo traz a janela de volta",
                  "id-ID": "Membuka Nyxs lagi memunculkan jendelanya",
                  "ja-JP": "もう一度開くと、元のウィンドウが表示されます",
                  "ko-KR": "Nyxs를 다시 열면 기존 창이 나타납니다",
                  "hi-IN": "Nyxs दोबारा खोलने पर वही विंडो लौटती है"
                }
              },
              {
                "tag": "new",
                "text": {
                  "en-US": "Error reports, with a switch in Privacy",
                  "es-ES": "Informes de errores, con interruptor en Privacidad",
                  "fr-FR": "Rapports d’erreur, à régler dans Confidentialité",
                  "de-DE": "Fehlerberichte, abschaltbar unter Datenschutz",
                  "it-IT": "Segnalazioni errori, disattivabili in Privacy",
                  "pt-BR": "Relatórios de erros, com opção em Privacidade",
                  "id-ID": "Laporan galat, bisa dimatikan di Privasi",
                  "ja-JP": "エラーレポート(プライバシーでオフにできます)",
                  "ko-KR": "오류 보고서, 개인정보에서 끌 수 있음",
                  "hi-IN": "त्रुटि रिपोर्ट, गोपनीयता में बंद कर सकते हैं"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.8.98",
    "date": "December 11, 2026",
    "added": [
      "Deleting a session can be undone: a notice in the corner offers Undo for 10 seconds, also after deleting several at once.",
      "Switching to another Claude account offers to compact your large recent sessions first, so the new account doesn't spend its limit reading them whole.",
      "Sakura Drift, Night: the cherry-blossom theme by moonlight, for dark windows. Both Sakura themes are now on the theme card, where you can try them and apply them.",
      "The Nyxs provider: accounts with access to it can chat with a model included with their account, with no API key. It appears on its own in the model menu."
    ],
    "improved": [
      "The permission card asks a full question about the command, file or tool and says what the command is for. Esc rejects, Ctrl+Enter allows once, and the option to always allow is in the menu beside it.",
      "Trusting a folder, enabling a project's configuration and creating its memory are now short questions that say what that configuration turns on.",
      "With semantic search turned on in Settings › Privacy, every project is indexed when you open it, without asking in each one. You can leave a project out there.",
      "The side panel keeps its own width in each session.",
      "In a voice call, the orb says \"Working on it…\" while Claude or Claude Code is at work and nobody is talking.",
      "The session list stays still while the pointer is over it or a menu is open."
    ],
    "fixed": [
      "A project's linters, formatters and language servers only run once you trust its folder, and Cursor and OpenCode ask before loading a project's own configuration.",
      "Switching Claude accounts no longer mixes their sign-ins, and each chat goes on with its whole conversation.",
      "MiniMax M3.1 and M4 use the reasoning level you pick; before, they always reasoned at the maximum.",
      "Music and voice calls no longer stop when the theme changes.",
      "Switching or deleting a session no longer flashes another theme's colors.",
      "A reply no longer loses its last text or its usage when it ends."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Clearer permission card",
            "es-ES": "Permisos más claros",
            "fr-FR": "Autorisations plus claires",
            "de-DE": "Klarere Berechtigungen",
            "it-IT": "Permessi più chiari",
            "pt-BR": "Permissões mais claras",
            "id-ID": "Kartu izin lebih jelas",
            "ja-JP": "わかりやすい権限カード",
            "ko-KR": "더 명확한 권한 카드",
            "hi-IN": "साफ़ अनुमति कार्ड"
          },
          "desc": {
            "en-US": "It says what each command is for. Esc rejects, Ctrl+Enter allows once.",
            "es-ES": "Dice para qué sirve cada comando. Esc rechaza, Ctrl+Enter permite una vez.",
            "fr-FR": "Elle dit à quoi sert chaque commande. Échap refuse, Ctrl+Enter autorise.",
            "de-DE": "Sie sagt, wofür ein Befehl ist. Esc lehnt ab, Ctrl+Enter lässt zu.",
            "it-IT": "Dice a cosa serve ogni comando. Esc rifiuta, Ctrl+Enter consente.",
            "pt-BR": "Diz para que serve cada comando. Esc rejeita, Ctrl+Enter permite.",
            "id-ID": "Menjelaskan guna tiap perintah. Esc menolak, Ctrl+Enter mengizinkan.",
            "ja-JP": "コマンドの目的を表示。Escで拒否、Ctrl+Enterで許可。",
            "ko-KR": "명령의 용도를 알려 줍니다. Esc는 거부, Ctrl+Enter는 허용.",
            "hi-IN": "बताता है कमांड किस लिए है। Esc से मना, Ctrl+Enter से अनुमति।"
          },
          "scene": {
            "kind": "icon",
            "icon": "shield"
          }
        },
        {
          "title": {
            "en-US": "Undo a delete",
            "es-ES": "Deshaz un borrado",
            "fr-FR": "Annulez une suppression",
            "de-DE": "Löschen rückgängig",
            "it-IT": "Annulla l’eliminazione",
            "pt-BR": "Desfaça a exclusão",
            "id-ID": "Urungkan hapus",
            "ja-JP": "削除を元に戻す",
            "ko-KR": "삭제 되돌리기",
            "hi-IN": "मिटाना वापस लें"
          },
          "desc": {
            "en-US": "Deleted the wrong session? You have 10 seconds to bring it back.",
            "es-ES": "¿Borraste la sesión que no era? Tienes 10 segundos para recuperarla.",
            "fr-FR": "Mauvaise session supprimée ? Vous avez 10 secondes pour la récupérer.",
            "de-DE": "Falsche Sitzung gelöscht? Du hast 10 Sekunden, sie zurückzuholen.",
            "it-IT": "Sessione sbagliata? Hai 10 secondi per recuperarla.",
            "pt-BR": "Excluiu a sessão errada? Você tem 10 segundos para recuperá-la.",
            "id-ID": "Salah hapus sesi? Ada 10 detik untuk mengembalikannya.",
            "ja-JP": "間違えて消しても、10秒以内なら元に戻せます。",
            "ko-KR": "잘못 삭제했나요? 10초 안에 되돌릴 수 있습니다.",
            "hi-IN": "ग़लत सेशन मिट गया? वापस लाने के लिए 10 सेकंड हैं।"
          },
          "scene": {
            "kind": "reactions",
            "steps": [
              {
                "pose": "shy",
                "text": {
                  "en-US": "oops, wrong one",
                  "es-ES": "uy, esa no era",
                  "fr-FR": "oups, pas celle-là",
                  "de-DE": "ups, die falsche",
                  "it-IT": "ops, non quella",
                  "pt-BR": "ops, era outra",
                  "id-ID": "ups, salah",
                  "ja-JP": "あ、違う",
                  "ko-KR": "앗, 이게 아닌데",
                  "hi-IN": "अरे, यह नहीं"
                }
              },
              {
                "pose": "celebrate",
                "text": {
                  "en-US": "it's back!",
                  "es-ES": "¡ya volvió!",
                  "fr-FR": "la revoilà !",
                  "de-DE": "wieder da!",
                  "it-IT": "eccola di nuovo!",
                  "pt-BR": "voltou!",
                  "id-ID": "sudah kembali!",
                  "ja-JP": "戻った!",
                  "ko-KR": "돌아왔다!",
                  "hi-IN": "वापस आ गया!"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Sakura by moonlight",
            "es-ES": "Sakura a la luz lunar",
            "fr-FR": "Sakura au clair de lune",
            "de-DE": "Sakura im Mondlicht",
            "it-IT": "Sakura al chiaro di luna",
            "pt-BR": "Sakura ao luar",
            "id-ID": "Sakura di cahaya bulan",
            "ja-JP": "月夜の桜テーマ",
            "ko-KR": "달빛 벚꽃 테마",
            "hi-IN": "चाँदनी में Sakura"
          },
          "desc": {
            "en-US": "The cherry-blossom theme now has a night version for dark windows.",
            "es-ES": "El tema de los cerezos tiene ahora versión de noche para ventanas oscuras.",
            "fr-FR": "Le thème des cerisiers a sa version de nuit, pour les fenêtres sombres.",
            "de-DE": "Das Kirschblüten-Design gibt es jetzt auch für dunkle Fenster.",
            "it-IT": "Il tema dei ciliegi ha ora una versione notturna per finestre scure.",
            "pt-BR": "O tema das cerejeiras agora tem versão noturna para janelas escuras.",
            "id-ID": "Tema sakura kini punya versi malam untuk jendela gelap.",
            "ja-JP": "桜のテーマに、ダークウィンドウ向けの夜版が加わりました。",
            "ko-KR": "벚꽃 테마에 어두운 창용 밤 버전이 생겼습니다.",
            "hi-IN": "चेरी ब्लॉसम थीम का अब रात वाला रूप भी है।"
          },
          "scene": {
            "kind": "icon",
            "icon": "palette"
          }
        },
        {
          "title": {
            "en-US": "Switch accounts for less",
            "es-ES": "Cambia y gasta menos",
            "fr-FR": "Changez à moindre coût",
            "de-DE": "Sparsam wechseln",
            "it-IT": "Cambia e spendi meno",
            "pt-BR": "Troque e gaste menos",
            "id-ID": "Ganti akun lebih hemat",
            "ja-JP": "お得にアカウント切替",
            "ko-KR": "알뜰한 계정 전환",
            "hi-IN": "कम खर्च में खाता बदलें"
          },
          "desc": {
            "en-US": "Compact big sessions before moving to another Claude account.",
            "es-ES": "Compacta las sesiones grandes antes de pasar a otra cuenta de Claude.",
            "fr-FR": "Compactez les grandes sessions avant de changer de compte Claude.",
            "de-DE": "Komprimiere große Sitzungen vor dem Wechsel des Claude-Kontos.",
            "it-IT": "Compatta le sessioni grandi prima di cambiare account Claude.",
            "pt-BR": "Compacte as sessões grandes antes de mudar de conta do Claude.",
            "id-ID": "Padatkan sesi besar sebelum pindah ke akun Claude lain.",
            "ja-JP": "Claudeアカウントを切り替える前に、大きなセッションを圧縮。",
            "ko-KR": "다른 Claude 계정으로 옮기기 전에 큰 세션을 압축하세요.",
            "hi-IN": "दूसरे Claude खाते पर जाने से पहले बड़े सेशन छोटे करें।"
          },
          "scene": {
            "kind": "icon",
            "icon": "gauge"
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "ほかにも",
            "ko-KR": "그리고",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "A steadier session list and more care with projects you don't know.",
            "es-ES": "Una lista de sesiones más quieta y más cuidado con proyectos ajenos.",
            "fr-FR": "Une liste plus stable et plus de prudence avec les projets inconnus.",
            "de-DE": "Eine ruhigere Sitzungsliste und mehr Vorsicht bei fremden Projekten.",
            "it-IT": "Un elenco più stabile e più cautela con i progetti sconosciuti.",
            "pt-BR": "Uma lista mais estável e mais cuidado com projetos desconhecidos.",
            "id-ID": "Daftar sesi lebih tenang dan lebih hati-hati pada proyek asing.",
            "ja-JP": "一覧が動かず、知らないプロジェクトにもより慎重に。",
            "ko-KR": "더 안정된 목록, 낯선 프로젝트에는 더 신중하게.",
            "hi-IN": "स्थिर सूची, और अनजान प्रोजेक्ट में ज़्यादा सावधानी।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "improved",
                "text": {
                  "en-US": "The side panel has its own width in each session",
                  "es-ES": "El panel lateral tiene su ancho en cada sesión",
                  "fr-FR": "Le panneau latéral a sa largeur dans chaque session",
                  "de-DE": "Das Seitenpanel hat in jeder Sitzung seine Breite",
                  "it-IT": "Il pannello laterale ha la sua larghezza per sessione",
                  "pt-BR": "O painel lateral tem sua largura em cada sessão",
                  "id-ID": "Panel samping punya lebar sendiri di tiap sesi",
                  "ja-JP": "サイドパネルの幅をセッションごとに保存",
                  "ko-KR": "사이드 패널 너비를 세션마다 저장",
                  "hi-IN": "साइड पैनल की चौड़ाई हर सेशन में अलग"
                }
              },
              {
                "tag": "fixed",
                "text": {
                  "en-US": "Music and calls go on when the theme changes",
                  "es-ES": "La música y las llamadas siguen al cambiar el tema",
                  "fr-FR": "Musique et appels continuent au changement de thème",
                  "de-DE": "Musik und Anrufe laufen beim Design-Wechsel weiter",
                  "it-IT": "Musica e chiamate continuano al cambio di tema",
                  "pt-BR": "Música e chamadas continuam ao trocar o tema",
                  "id-ID": "Musik dan panggilan tetap jalan saat tema berganti",
                  "ja-JP": "テーマを変えても音楽と通話が続きます",
                  "ko-KR": "테마를 바꿔도 음악과 통화가 이어집니다",
                  "hi-IN": "थीम बदलने पर भी संगीत और कॉल चलते हैं"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.8.97",
    "date": "December 11, 2026",
    "added": [
      "Voice calls now use Claude's live voice: talk naturally, and each task goes to its own Claude Code session, new or recent, while you keep talking. Sign in to claude.ai in the built-in browser to use it; without that, calls work as before.",
      "During a call, an orb over the message box moves with whoever is speaking, with live captions under it, and what you both say appears in the chat.",
      "In a call, ask which sessions are working or waiting for you: Claude tells you when one needs a permission or an answer, and you can give it by voice."
    ],
    "improved": [
      "The chat leaves room at its end for the mascot, so it no longer covers the last message."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Talk with Claude live",
            "es-ES": "Habla con Claude en vivo",
            "fr-FR": "Parlez à Claude en direct",
            "de-DE": "Live mit Claude sprechen",
            "it-IT": "Parla con Claude dal vivo",
            "pt-BR": "Fale com Claude ao vivo",
            "id-ID": "Bicara langsung",
            "ja-JP": "Claudeとライブ通話",
            "ko-KR": "Claude와 실시간 통화",
            "hi-IN": "Claude से लाइव बात"
          },
          "desc": {
            "en-US": "Keep talking while each task runs in its own Claude Code session.",
            "es-ES": "Sigue hablando mientras cada tarea avanza en su propia sesión de Claude Code.",
            "fr-FR": "Continuez à parler pendant que chaque tâche avance dans sa propre session.",
            "de-DE": "Sprich weiter, während jede Aufgabe in ihrer eigenen Sitzung läuft.",
            "it-IT": "Continua a parlare mentre ogni attività procede nella sua sessione.",
            "pt-BR": "Continue falando enquanto cada tarefa roda na própria sessão.",
            "id-ID": "Terus bicara sementara tiap tugas berjalan di sesinya sendiri.",
            "ja-JP": "話している間も、タスクはそれぞれのセッションで進みます。",
            "ko-KR": "대화하는 동안 작업은 각자의 세션에서 진행됩니다.",
            "hi-IN": "बात करते रहें, हर काम अपने सेशन में चलता है।"
          },
          "scene": {
            "kind": "reply",
            "voice": true,
            "quote": {
              "en-US": "what changed today?",
              "es-ES": "¿qué cambió hoy?",
              "fr-FR": "quoi de neuf aujourd’hui ?",
              "de-DE": "was ist heute neu?",
              "it-IT": "cosa è cambiato oggi?",
              "pt-BR": "o que mudou hoje?",
              "id-ID": "apa yang berubah?",
              "ja-JP": "今日の変更は?",
              "ko-KR": "오늘 뭐가 바뀌었어?",
              "hi-IN": "आज क्या बदला?"
            }
          }
        },
        {
          "title": {
            "en-US": "See who is speaking",
            "es-ES": "Mira quién habla",
            "fr-FR": "Voyez qui parle",
            "de-DE": "Sieh, wer spricht",
            "it-IT": "Vedi chi parla",
            "pt-BR": "Veja quem fala",
            "id-ID": "Lihat siapa bicara",
            "ja-JP": "話し手が見える",
            "ko-KR": "누가 말하는지 보기",
            "hi-IN": "देखें कौन बोल रहा है"
          },
          "desc": {
            "en-US": "An orb moves with each voice, with live captions under it.",
            "es-ES": "Un círculo se mueve con cada voz, con subtítulos en vivo debajo.",
            "fr-FR": "Un cercle bouge avec chaque voix, sous-titres en direct en dessous.",
            "de-DE": "Ein Kreis bewegt sich mit jeder Stimme, darunter Live-Untertitel.",
            "it-IT": "Un cerchio si muove con ogni voce, con sottotitoli dal vivo sotto.",
            "pt-BR": "Um círculo se move com cada voz, com legendas ao vivo embaixo.",
            "id-ID": "Lingkaran bergerak mengikuti suara, dengan teks langsung di bawahnya.",
            "ja-JP": "声に合わせて円が動き、下に字幕が流れます。",
            "ko-KR": "목소리에 맞춰 원이 움직이고 아래에 자막이 나옵니다.",
            "hi-IN": "हर आवाज़ के साथ गोला हिलता है, नीचे लाइव कैप्शन।"
          },
          "scene": {
            "kind": "icon",
            "icon": "mic"
          }
        },
        {
          "title": {
            "en-US": "Answer by voice",
            "es-ES": "Responde con la voz",
            "fr-FR": "Répondez à la voix",
            "de-DE": "Per Stimme antworten",
            "it-IT": "Rispondi a voce",
            "pt-BR": "Responda por voz",
            "id-ID": "Jawab dengan suara",
            "ja-JP": "声で返答",
            "ko-KR": "음성으로 답하기",
            "hi-IN": "आवाज़ से जवाब दें"
          },
          "desc": {
            "en-US": "Claude tells you when a session needs you. Allow it or answer aloud.",
            "es-ES": "Claude te avisa si una sesión te necesita. Da permiso o responde hablando.",
            "fr-FR": "Claude vous prévient si une session vous attend. Autorisez ou répondez à voix haute.",
            "de-DE": "Claude sagt dir, wenn eine Sitzung dich braucht. Erlaube oder antworte laut.",
            "it-IT": "Claude ti avvisa se una sessione ha bisogno di te. Consenti o rispondi a voce.",
            "pt-BR": "Claude avisa quando uma sessão precisa de você. Permita ou responda falando.",
            "id-ID": "Claude memberi tahu saat sesi membutuhkanmu. Izinkan atau jawab dengan suara.",
            "ja-JP": "セッションの確認待ちをClaudeが知らせます。声で許可や返答ができます。",
            "ko-KR": "세션이 기다리면 Claude가 알려줍니다. 말로 허용하거나 답하세요.",
            "hi-IN": "सेशन को आपकी ज़रूरत हो तो Claude बताता है। बोलकर अनुमति या जवाब दें।"
          },
          "scene": {
            "kind": "reactions",
            "steps": [
              {
                "pose": "celebrate",
                "text": {
                  "en-US": "yes, allow it",
                  "es-ES": "sí, dale permiso",
                  "fr-FR": "oui, autorise",
                  "de-DE": "ja, erlaub es",
                  "it-IT": "sì, consenti",
                  "pt-BR": "sim, pode permitir",
                  "id-ID": "ya, izinkan",
                  "ja-JP": "はい、許可して",
                  "ko-KR": "응, 허용해",
                  "hi-IN": "हाँ, अनुमति दो"
                }
              },
              {
                "pose": "code",
                "text": {
                  "en-US": "use the main branch",
                  "es-ES": "usa la rama main",
                  "fr-FR": "utilise main",
                  "de-DE": "nimm main",
                  "it-IT": "usa il ramo main",
                  "pt-BR": "use a branch main",
                  "id-ID": "pakai branch main",
                  "ja-JP": "mainを使って",
                  "ko-KR": "main 브랜치로 해",
                  "hi-IN": "main ब्रांच लो"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "ほかにも",
            "ko-KR": "그리고",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "Ask how your sessions are going, and a clearer end of the chat.",
            "es-ES": "Pregunta cómo van tus sesiones, y un final del chat más despejado.",
            "fr-FR": "Demandez où en sont vos sessions, et une fin de chat plus dégagée.",
            "de-DE": "Frag nach deinen Sitzungen, und ein freieres Chat-Ende.",
            "it-IT": "Chiedi come vanno le sessioni, e una fine della chat più libera.",
            "pt-BR": "Pergunte como vão suas sessões, e um fim de chat mais livre.",
            "id-ID": "Tanyakan kabar sesimu, dan akhir chat yang lebih lega.",
            "ja-JP": "セッションの様子を聞けて、チャットの末尾も見やすく。",
            "ko-KR": "세션 상황을 물어보고, 채팅 끝부분도 더 깔끔하게.",
            "hi-IN": "सेशन का हाल पूछें, और चैट का अंत ज़्यादा साफ़।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "new",
                "text": {
                  "en-US": "Ask in a call which sessions are working",
                  "es-ES": "Pregunta en una llamada qué sesiones trabajan",
                  "fr-FR": "Demandez en appel quelles sessions travaillent",
                  "de-DE": "Im Anruf fragen, welche Sitzungen arbeiten",
                  "it-IT": "Chiedi in chiamata quali sessioni lavorano",
                  "pt-BR": "Pergunte na chamada quais sessões trabalham",
                  "id-ID": "Tanya saat panggilan sesi mana yang bekerja",
                  "ja-JP": "通話中に、作業中のセッションを聞けます",
                  "ko-KR": "통화 중 어떤 세션이 작업 중인지 묻기",
                  "hi-IN": "कॉल में पूछें कौन से सेशन काम कर रहे हैं"
                }
              },
              {
                "tag": "fixed",
                "text": {
                  "en-US": "The mascot no longer covers the last message",
                  "es-ES": "La mascota ya no tapa el último mensaje",
                  "fr-FR": "La mascotte ne cache plus le dernier message",
                  "de-DE": "Das Maskottchen verdeckt die letzte Nachricht nicht mehr",
                  "it-IT": "La mascotte non copre più l’ultimo messaggio",
                  "pt-BR": "O mascote não cobre mais a última mensagem",
                  "id-ID": "Maskot tak lagi menutupi pesan terakhir",
                  "ja-JP": "マスコットが最後のメッセージに重ならなくなりました",
                  "ko-KR": "마스코트가 마지막 메시지를 가리지 않습니다",
                  "hi-IN": "मैस्कॉट अब आख़िरी संदेश को नहीं ढकता"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.8.96",
    "date": "December 11, 2026",
    "added": [
      "A server's row in the preview fills with particles while it starts, and its page opens once the fill is complete; pick Sparks, Liquid, Swarm, Sand, Random or None in Settings › Appearance."
    ],
    "improved": [
      "While a server starts, its row shows the progress and its cancel button, without the output card under it."
    ],
    "fixed": [
      "Replies stay in your language when your message carries a screenshot, pasted text, a file or a page element in another language.",
      "Deleting or archiving a session no longer warns about uncommitted files whose changes are already on the remote."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Animated server start",
            "es-ES": "Arranque animado",
            "fr-FR": "Démarrage animé",
            "de-DE": "Animierter Start",
            "it-IT": "Avvio animato",
            "pt-BR": "Início animado",
            "id-ID": "Mulai beranimasi",
            "ja-JP": "起動アニメーション",
            "ko-KR": "서버 시작 애니메이션",
            "hi-IN": "एनिमेटेड स्टार्ट"
          },
          "desc": {
            "en-US": "A server's row fills with particles while it starts. Pick one in Appearance.",
            "es-ES": "La fila de un servidor se llena de partículas al arrancar. Elige una en Apariencia.",
            "fr-FR": "La ligne du serveur se remplit de particules au démarrage. À choisir dans Apparence.",
            "de-DE": "Die Serverzeile füllt sich beim Start mit Partikeln. Wählbar unter Darstellung.",
            "it-IT": "La riga del server si riempie di particelle all’avvio. Scegline una in Aspetto.",
            "pt-BR": "A linha do servidor se enche de partículas ao iniciar. Escolha em Aparência.",
            "id-ID": "Baris server terisi partikel saat dimulai. Pilih gayanya di Tampilan.",
            "ja-JP": "サーバーの起動中、行がパーティクルで満たされます。外観で選べます。",
            "ko-KR": "서버가 시작되는 동안 행이 입자로 채워집니다. 모양에서 고르세요.",
            "hi-IN": "सर्वर शुरू होते समय उसकी पंक्ति कणों से भरती है। रूप-रंग में चुनें।"
          },
          "scene": { "kind": "icon", "icon": "sparkles" }
        },
        {
          "title": {
            "en-US": "Replies in your language",
            "es-ES": "Respuestas en tu idioma",
            "fr-FR": "Dans votre langue",
            "de-DE": "In deiner Sprache",
            "it-IT": "Nella tua lingua",
            "pt-BR": "No seu idioma",
            "id-ID": "Dalam bahasamu",
            "ja-JP": "あなたの言語で返答",
            "ko-KR": "내 언어로 답변",
            "hi-IN": "आपकी भाषा में जवाब"
          },
          "desc": {
            "en-US": "A screenshot or pasted text in English no longer switches the reply's language.",
            "es-ES": "Una captura o un texto pegado en inglés ya no cambian el idioma de la respuesta.",
            "fr-FR": "Une capture ou un texte collé en anglais ne change plus la langue de la réponse.",
            "de-DE": "Englische Screenshots oder eingefügte Texte ändern die Antwortsprache nicht mehr.",
            "it-IT": "Screenshot o testo incollato in inglese non cambiano più la lingua della risposta.",
            "pt-BR": "Uma captura ou texto colado em inglês não muda mais o idioma da resposta.",
            "id-ID": "Screenshot atau teks tempelan berbahasa Inggris tak lagi mengubah bahasa balasan.",
            "ja-JP": "英語のスクリーンショットや貼り付けたテキストで返答の言語が変わらなくなりました。",
            "ko-KR": "영어 스크린샷이나 붙여넣은 텍스트 때문에 답변 언어가 바뀌지 않습니다.",
            "hi-IN": "अंग्रेज़ी स्क्रीनशॉट या चिपकाया टेक्स्ट अब जवाब की भाषा नहीं बदलता।"
          },
          "scene": {
            "kind": "reply",
            "quote": {
              "en-US": "why does it fail at night?",
              "es-ES": "¿por qué falla de madrugada?",
              "fr-FR": "pourquoi ça plante la nuit ?",
              "de-DE": "warum bricht es nachts ab?",
              "it-IT": "perché si blocca di notte?",
              "pt-BR": "por que falha de madrugada?",
              "id-ID": "kenapa gagal tiap malam?",
              "ja-JP": "なぜ夜中に落ちるの?",
              "ko-KR": "왜 새벽마다 실패해?",
              "hi-IN": "रात में क्यों फेल होता है?"
            },
            "attach": [{ "icon": "image", "label": "screenshot.png" }]
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "ほかにも",
            "ko-KR": "그리고",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "Cancel a starting server from its row, and fewer false warnings.",
            "es-ES": "Cancela un servidor desde su fila, y menos avisos falsos.",
            "fr-FR": "Annulez un serveur depuis sa ligne, et moins de fausses alertes.",
            "de-DE": "Server in ihrer Zeile abbrechen, und weniger falsche Warnungen.",
            "it-IT": "Annulla un server dalla sua riga, e meno avvisi falsi.",
            "pt-BR": "Cancele um servidor pela linha dele, e menos avisos falsos.",
            "id-ID": "Batalkan server dari barisnya, dan lebih sedikit peringatan palsu.",
            "ja-JP": "起動中のサーバーを行から取り消せ、誤った警告も減りました。",
            "ko-KR": "행에서 서버 시작을 취소하고, 잘못된 경고도 줄었습니다.",
            "hi-IN": "पंक्ति से ही सर्वर रद्द करें, और कम गलत चेतावनियाँ।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "improved",
                "text": {
                  "en-US": "Cancel a starting server right from its row",
                  "es-ES": "Cancela un servidor que arranca desde su fila",
                  "fr-FR": "Annulez un serveur qui démarre depuis sa ligne",
                  "de-DE": "Startende Server direkt in ihrer Zeile abbrechen",
                  "it-IT": "Annulla l’avvio di un server dalla sua riga",
                  "pt-BR": "Cancele um servidor iniciando direto na linha",
                  "id-ID": "Batalkan server yang sedang dimulai dari barisnya",
                  "ja-JP": "起動中のサーバーを行から直接キャンセル",
                  "ko-KR": "시작 중인 서버를 행에서 바로 취소",
                  "hi-IN": "शुरू हो रहे सर्वर को उसकी पंक्ति से रद्द करें"
                }
              },
              {
                "tag": "fixed",
                "text": {
                  "en-US": "Deleting a session no longer warns about pushed changes",
                  "es-ES": "Borrar una sesión ya no avisa de cambios ya subidos",
                  "fr-FR": "Supprimer une session ne signale plus les changements poussés",
                  "de-DE": "Löschen warnt nicht mehr vor gepushten Änderungen",
                  "it-IT": "Eliminare una sessione non avvisa più di modifiche inviate",
                  "pt-BR": "Excluir uma sessão não avisa mais de mudanças enviadas",
                  "id-ID": "Hapus sesi tak lagi memberi peringatan keliru",
                  "ja-JP": "送信済みの変更でセッション削除の警告が出なくなりました",
                  "ko-KR": "이미 푸시한 변경으로 세션 삭제 경고가 뜨지 않습니다",
                  "hi-IN": "सेशन हटाने पर पुश किए बदलावों की चेतावनी नहीं आती"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.8.95",
    "date": "December 11, 2026",
    "fixed": [
      "The window's close button works again with the system tray on: it hides Nyxs in the tray.",
      "The start-up splash shows the Nyxs logo again in the installed app."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Two quick fixes",
            "es-ES": "Dos arreglos rápidos",
            "fr-FR": "Deux correctifs",
            "de-DE": "Zwei Korrekturen",
            "it-IT": "Due correzioni",
            "pt-BR": "Duas correções",
            "id-ID": "Dua perbaikan",
            "ja-JP": "2つの修正",
            "ko-KR": "두 가지 수정",
            "hi-IN": "दो सुधार"
          },
          "desc": {
            "en-US": "Closing the window works again, and the splash shows its logo.",
            "es-ES": "Cerrar la ventana vuelve a funcionar y el splash muestra su logo.",
            "fr-FR": "Fermer la fenêtre fonctionne à nouveau et l’écran d’accueil montre son logo.",
            "de-DE": "Das Fenster schließt wieder, und der Startbildschirm zeigt sein Logo.",
            "it-IT": "Chiudere la finestra funziona di nuovo e la schermata iniziale mostra il logo.",
            "pt-BR": "Fechar a janela voltou a funcionar e a abertura mostra o logo.",
            "id-ID": "Menutup jendela berfungsi lagi, dan layar pembuka menampilkan logonya.",
            "ja-JP": "ウィンドウを閉じられるようになり、起動画面にロゴが表示されます。",
            "ko-KR": "창 닫기가 다시 작동하고 시작 화면에 로고가 표시됩니다.",
            "hi-IN": "विंडो फिर से बंद होती है और स्प्लैश में लोगो दिखता है।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "fixed",
                "text": {
                  "en-US": "The close button hides Nyxs in the tray",
                  "es-ES": "El botón de cerrar oculta Nyxs en la bandeja",
                  "fr-FR": "Le bouton Fermer masque Nyxs dans la barre",
                  "de-DE": "Schließen blendet Nyxs im Infobereich aus",
                  "it-IT": "Chiudi nasconde Nyxs nell’area di notifica",
                  "pt-BR": "Fechar oculta o Nyxs na bandeja",
                  "id-ID": "Tombol tutup menyembunyikan Nyxs di baki",
                  "ja-JP": "閉じるボタンで Nyxs をトレイに隠します",
                  "ko-KR": "닫기 버튼이 Nyxs를 트레이로 숨깁니다",
                  "hi-IN": "बंद बटन Nyxs को ट्रे में छिपाता है"
                }
              },
              {
                "tag": "fixed",
                "text": {
                  "en-US": "The splash shows the logo again",
                  "es-ES": "El splash vuelve a mostrar el logo",
                  "fr-FR": "L’écran d’accueil affiche à nouveau le logo",
                  "de-DE": "Der Startbildschirm zeigt wieder das Logo",
                  "it-IT": "La schermata iniziale mostra di nuovo il logo",
                  "pt-BR": "A abertura volta a mostrar o logo",
                  "id-ID": "Layar pembuka menampilkan logo lagi",
                  "ja-JP": "起動画面にロゴが再び表示されます",
                  "ko-KR": "시작 화면에 로고가 다시 표시됩니다",
                  "hi-IN": "स्प्लैश में फिर से लोगो दिखता है"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.8.94",
    "date": "December 11, 2026",
    "added": [
      "Search in Settings finds any setting on any page, opens it and lights the row up.",
      "Choose what happens when you ask a session for something unrelated: ask first, do it there, or start a new session.",
      "Voice calls speak your language with the voice and speed you pick in Settings › Capabilities, and you can hear each voice before choosing.",
      "Pages, images, PDFs and videos the agent writes open in the built-in browser on their own.",
      "A Focus transcript view shows only your messages and the replies.",
      "Nyxs can start at login, live in the system tray, and use your own Quick Entry and dictation shortcuts.",
      "Export your data as a zip with your chats, artifacts and settings, with keys and tokens left out.",
      "Default models for project coordinators and threads, and a way to reset active threads to them.",
      "Turn artifacts, inline visuals, chat search and Claude Code's auto memory on or off."
    ],
    "improved": [
      "Every Settings page follows Claude's layout, texts and defaults, one page at a time.",
      "Providers is a list with its own page for each provider, its accounts and its models.",
      "Usage shows each plan's limits with where your pace is heading, your activity, and use by provider and model.",
      "Plugins in Settings lists your connectors, skills and plugins, active ones first, and the marketplaces they come from.",
      "Notifications choose per kind between off, a badge or banners; the app only flashes for permissions and questions.",
      "A response font, a code font size and an option to scroll to the end when you send.",
      "Auto-opened pull requests start as drafts, and sessions are labelled by state by default.",
      "An empty sidebar says where your sessions will show up, over a small night sky.",
      "A new splash: the two pieces of the N come together and \"Nyxs\" is revealed with a violet shine.",
      "Agents keep working after creating a session when they still have work to do."
    ],
    "fixed": [
      "Claude plans are named Pro, Max and Ultra; an Ultra account no longer shows as Max.",
      "The voice call used the English voice even when the app was in another language.",
      "The chat font setting did nothing; replies now use the response font you choose."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Search any setting",
            "es-ES": "Busca cualquier ajuste",
            "fr-FR": "Cherchez un réglage",
            "de-DE": "Jede Einstellung finden",
            "it-IT": "Cerca ogni impostazione",
            "pt-BR": "Busque qualquer ajuste",
            "id-ID": "Cari pengaturan apa pun",
            "ja-JP": "どの設定も検索",
            "ko-KR": "모든 설정 검색",
            "hi-IN": "कोई भी सेटिंग खोजें"
          },
          "desc": {
            "en-US": "Type in Settings' search box: it opens the page and lights the row up.",
            "es-ES": "Escribe en el buscador de Ajustes: abre la página y resalta la fila.",
            "fr-FR": "Tapez dans la recherche des réglages : la page s’ouvre et la ligne s’allume.",
            "de-DE": "Tippe ins Suchfeld der Einstellungen: Die Seite öffnet sich, die Zeile leuchtet.",
            "it-IT": "Scrivi nella ricerca delle impostazioni: apre la pagina ed evidenzia la riga.",
            "pt-BR": "Digite na busca dos Ajustes: abre a página e destaca a linha.",
            "id-ID": "Ketik di kolom cari Pengaturan: halamannya terbuka dan barisnya disorot.",
            "ja-JP": "設定の検索欄に入力すると、そのページが開いて行が光ります。",
            "ko-KR": "설정 검색창에 입력하면 해당 페이지가 열리고 행이 강조됩니다.",
            "hi-IN": "सेटिंग्स की खोज में लिखें: पेज खुलेगा और पंक्ति चमकेगी।"
          },
          "scene": {
            "kind": "icon",
            "icon": "search"
          }
        },
        {
          "title": {
            "en-US": "Unrelated? New session",
            "es-ES": "¿Otra cosa? Sesión nueva",
            "fr-FR": "Autre sujet, autre session",
            "de-DE": "Anderes? Neue Sitzung",
            "it-IT": "Altro? Nuova sessione",
            "pt-BR": "Outro assunto? Nova sessão",
            "id-ID": "Hal lain? Sesi baru",
            "ja-JP": "別件？新しいセッション",
            "ko-KR": "다른 일? 새 세션",
            "hi-IN": "कुछ और? नया सेशन"
          },
          "desc": {
            "en-US": "Ask for something else and Nyxs asks first, does it there or starts a new session.",
            "es-ES": "Pide otra cosa y Nyxs pregunta, la hace ahí o abre una sesión nueva.",
            "fr-FR": "Demandez autre chose : Nyxs demande, le fait ici ou ouvre une session.",
            "de-DE": "Bitte um etwas anderes: Nyxs fragt, erledigt es dort oder startet neu.",
            "it-IT": "Chiedi altro e Nyxs chiede, lo fa lì o apre una nuova sessione.",
            "pt-BR": "Peça outra coisa e o Nyxs pergunta, faz ali ou abre uma nova sessão.",
            "id-ID": "Minta hal lain, Nyxs bertanya, mengerjakannya di sana, atau buka sesi baru.",
            "ja-JP": "別件を頼むと、確認するか、その場でやるか、新しいセッションを開きます。",
            "ko-KR": "다른 일을 요청하면 먼저 묻거나, 그 자리에서 하거나, 새 세션을 엽니다.",
            "hi-IN": "कुछ और माँगें तो Nyxs पूछेगा, वहीं करेगा या नया सेशन खोलेगा।"
          },
          "scene": {
            "kind": "mascot",
            "steps": [
              {
                "pose": "think",
                "label": {
                  "en-US": "Unrelated task…",
                  "es-ES": "Tarea aparte…",
                  "fr-FR": "Autre tâche…",
                  "de-DE": "Andere Aufgabe…",
                  "it-IT": "Altro compito…",
                  "pt-BR": "Outra tarefa…",
                  "id-ID": "Tugas lain…",
                  "ja-JP": "別のタスク…",
                  "ko-KR": "다른 작업…",
                  "hi-IN": "अलग काम…"
                }
              },
              {
                "pose": "celebrate",
                "label": {
                  "en-US": "New session",
                  "es-ES": "Sesión nueva",
                  "fr-FR": "Nouvelle session",
                  "de-DE": "Neue Sitzung",
                  "it-IT": "Nuova sessione",
                  "pt-BR": "Nova sessão",
                  "id-ID": "Sesi baru",
                  "ja-JP": "新しいセッション",
                  "ko-KR": "새 세션",
                  "hi-IN": "नया सेशन"
                }
              }
            ]
          }
        },
        {
          "title": {
            "en-US": "Voices in your language",
            "es-ES": "Voces en tu idioma",
            "fr-FR": "Voix dans votre langue",
            "de-DE": "Stimmen in deiner Sprache",
            "it-IT": "Voci nella tua lingua",
            "pt-BR": "Vozes no seu idioma",
            "id-ID": "Suara dalam bahasa Anda",
            "ja-JP": "あなたの言語の声",
            "ko-KR": "내 언어의 음성",
            "hi-IN": "आपकी भाषा में आवाज़"
          },
          "desc": {
            "en-US": "Pick the language, voice and speed of voice calls, and hear each voice first.",
            "es-ES": "Elige idioma, voz y velocidad de las llamadas, y escucha cada voz antes.",
            "fr-FR": "Choisissez langue, voix et vitesse des appels, et écoutez chaque voix.",
            "de-DE": "Wähle Sprache, Stimme und Tempo der Anrufe und hör jede Stimme vorher.",
            "it-IT": "Scegli lingua, voce e velocità delle chiamate e ascolta ogni voce prima.",
            "pt-BR": "Escolha idioma, voz e velocidade das chamadas e ouça cada voz antes.",
            "id-ID": "Pilih bahasa, suara, dan kecepatan panggilan, dan dengarkan dulu tiap suara.",
            "ja-JP": "通話の言語・声・速さを選び、選ぶ前に声を試聴できます。",
            "ko-KR": "통화 언어, 음성, 속도를 고르고 미리 들어볼 수 있습니다.",
            "hi-IN": "कॉल की भाषा, आवाज़ और गति चुनें, पहले हर आवाज़ सुनें।"
          },
          "scene": {
            "kind": "icon",
            "icon": "mic"
          }
        },
        {
          "title": {
            "en-US": "Files open by themselves",
            "es-ES": "Archivos que se abren solos",
            "fr-FR": "Fichiers ouverts d’office",
            "de-DE": "Dateien öffnen sich",
            "it-IT": "File aperti da soli",
            "pt-BR": "Arquivos abrem sozinhos",
            "id-ID": "File terbuka sendiri",
            "ja-JP": "ファイルが自動で開く",
            "ko-KR": "파일이 자동으로 열림",
            "hi-IN": "फ़ाइलें अपने-आप खुलती हैं"
          },
          "desc": {
            "en-US": "Pages, images, PDFs and videos the agent writes open in the built-in browser.",
            "es-ES": "Las páginas, imágenes, PDF y vídeos que escribe el agente se abren en el navegador.",
            "fr-FR": "Pages, images, PDF et vidéos créés par l’agent s’ouvrent dans le navigateur.",
            "de-DE": "Seiten, Bilder, PDFs und Videos des Agenten öffnen sich im Browser.",
            "it-IT": "Pagine, immagini, PDF e video scritti dall’agente si aprono nel browser.",
            "pt-BR": "Páginas, imagens, PDFs e vídeos do agente abrem no navegador integrado.",
            "id-ID": "Halaman, gambar, PDF, dan video buatan agen terbuka di browser bawaan.",
            "ja-JP": "エージェントが書いたページ・画像・PDF・動画が内蔵ブラウザで開きます。",
            "ko-KR": "에이전트가 만든 페이지, 이미지, PDF, 동영상이 내장 브라우저에서 열립니다.",
            "hi-IN": "एजेंट के बनाए पेज, इमेज, PDF और वीडियो ब्राउज़र में खुलते हैं।"
          },
          "scene": {
            "kind": "icon",
            "icon": "globe"
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "ほかにも",
            "ko-KR": "그리고",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "Every Settings page redone, and Claude plans named right.",
            "es-ES": "Todas las páginas de Ajustes rehechas y los planes de Claude bien nombrados.",
            "fr-FR": "Toutes les pages des réglages refaites et les forfaits Claude bien nommés.",
            "de-DE": "Alle Einstellungsseiten neu, Claude-Pläne richtig benannt.",
            "it-IT": "Tutte le pagine delle impostazioni rifatte e i piani Claude ben nominati.",
            "pt-BR": "Todas as páginas dos Ajustes refeitas e os planos Claude bem nomeados.",
            "id-ID": "Semua halaman Pengaturan dibuat ulang dan paket Claude dinamai benar.",
            "ja-JP": "設定の全ページを刷新し、Claude のプラン名も正しく。",
            "ko-KR": "모든 설정 페이지를 새로 만들고 Claude 요금제 이름도 바로잡았습니다.",
            "hi-IN": "सभी सेटिंग पेज नए, और Claude प्लान के सही नाम।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "new",
                "text": {
                  "en-US": "Start at login and system tray",
                  "es-ES": "Inicio con el sistema y bandeja",
                  "fr-FR": "Lancement au démarrage et barre système",
                  "de-DE": "Autostart und Infobereich",
                  "it-IT": "Avvio automatico e area di notifica",
                  "pt-BR": "Iniciar com o sistema e bandeja",
                  "id-ID": "Mulai saat login dan baki sistem",
                  "ja-JP": "ログイン時に起動、システムトレイ",
                  "ko-KR": "로그인 시 시작, 시스템 트레이",
                  "hi-IN": "लॉगिन पर शुरू और सिस्टम ट्रे"
                }
              },
              {
                "tag": "fixed",
                "text": {
                  "en-US": "Ultra plans no longer show as Max",
                  "es-ES": "Los planes Ultra ya no salen como Max",
                  "fr-FR": "Les forfaits Ultra ne s’affichent plus en Max",
                  "de-DE": "Ultra-Pläne erscheinen nicht mehr als Max",
                  "it-IT": "I piani Ultra non appaiono più come Max",
                  "pt-BR": "Planos Ultra não aparecem mais como Max",
                  "id-ID": "Paket Ultra tak lagi tampil sebagai Max",
                  "ja-JP": "Ultra プランが Max と表示されなくなりました",
                  "ko-KR": "Ultra 요금제가 더 이상 Max로 표시되지 않음",
                  "hi-IN": "Ultra प्लान अब Max नहीं दिखते"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    "version": "0.8.93",
    "date": "December 10, 2026",
    "added": [
      "Settings are grouped like Claude's desktop app: Account, Providers and Usage; Appearance, Your Nyxs, Capabilities, Notifications and Privacy; Plugins and Code; and Desktop app.",
      "Choose a pixel avatar or upload a photo for your profile in Settings › Account; it's saved on your account and shows in the sidebar too.",
      "Bandi, a new pixel mascot, stands on the message box in place of Mango and reacts to what Nyxs is doing."
    ],
    "improved": [
      "Usage rebuilds your history from your saved sessions: every reply on the day it ran, under its provider and model, instead of one \"Earlier sessions\" lump.",
      "Pointing at the token distribution ring in Usage lifts the tick under the pointer and names its slice.",
      "Account follows Claude's layout and opens at once with what it showed last, instead of a spinner.",
      "Code's advanced options (language servers, the parallel agents cap, isolated sub-agents) now live in settings.json, opened from Settings › Code › Edit.",
      "Each chat keeps its own visual in the side panel when you switch chats.",
      "DeepSeek V4 on a custom endpoint follows the effort picker.",
      "The video editor's 3D scenes look more realistic, and heavy video jobs wait their turn across the whole computer."
    ],
    "fixed": [
      "Sign-in and connector errors show in the app's language.",
      "In a voice call, the \"finished\" chime plays only after Claude's voice is done."
    ],
    "card": {
      "v": 1,
      "slides": [
        {
          "title": {
            "en-US": "Settings, regrouped",
            "es-ES": "Ajustes reorganizados",
            "fr-FR": "Réglages réorganisés",
            "de-DE": "Einstellungen neu",
            "it-IT": "Impostazioni riordinate",
            "pt-BR": "Ajustes reorganizados",
            "id-ID": "Pengaturan ditata ulang",
            "ja-JP": "設定を整理",
            "ko-KR": "설정 재구성",
            "hi-IN": "सेटिंग्स नए ढंग से"
          },
          "desc": {
            "en-US": "Clearer groups for account, appearance, notifications, code and the desktop app.",
            "es-ES": "Grupos más claros: cuenta, apariencia, notificaciones, código y app de escritorio.",
            "fr-FR": "Des groupes plus clairs : compte, apparence, notifications, code et app de bureau.",
            "de-DE": "Klarere Gruppen für Konto, Darstellung, Mitteilungen, Code und Desktop-App.",
            "it-IT": "Gruppi più chiari: account, aspetto, notifiche, codice e app desktop.",
            "pt-BR": "Grupos mais claros: conta, aparência, notificações, código e app de desktop.",
            "id-ID": "Grup lebih jelas: akun, tampilan, notifikasi, kode, dan aplikasi desktop.",
            "ja-JP": "アカウント、外観、通知、コード、デスクトップアプリをわかりやすく整理。",
            "ko-KR": "계정, 모양, 알림, 코드, 데스크톱 앱을 더 알기 쉽게 정리했습니다.",
            "hi-IN": "खाता, रूप, सूचनाएँ, कोड और डेस्कटॉप ऐप के लिए साफ़ समूह।"
          },
          "scene": {
            "kind": "icon",
            "icon": "layers"
          }
        },
        {
          "title": {
            "en-US": "Your own avatar",
            "es-ES": "Tu propio avatar",
            "fr-FR": "Votre propre avatar",
            "de-DE": "Dein eigener Avatar",
            "it-IT": "Il tuo avatar",
            "pt-BR": "Seu próprio avatar",
            "id-ID": "Avatar milikmu",
            "ja-JP": "自分のアバター",
            "ko-KR": "나만의 아바타",
            "hi-IN": "आपका अपना अवतार"
          },
          "desc": {
            "en-US": "Pick a pixel creature or upload a photo. It's saved on your account.",
            "es-ES": "Elige una criatura pixel o sube una foto. Se guarda en tu cuenta.",
            "fr-FR": "Choisissez une créature pixel ou une photo, gardée dans votre compte.",
            "de-DE": "Wähle ein Pixelwesen oder lade ein Foto hoch. Es bleibt im Konto.",
            "it-IT": "Scegli una creatura pixel o carica una foto. Resta nel tuo account.",
            "pt-BR": "Escolha uma criatura pixel ou envie uma foto. Fica salvo na conta.",
            "id-ID": "Pilih makhluk piksel atau unggah foto. Tersimpan di akunmu.",
            "ja-JP": "ピクセルのキャラか写真を選べます。アカウントに保存されます。",
            "ko-KR": "픽셀 캐릭터를 고르거나 사진을 올리세요. 계정에 저장됩니다.",
            "hi-IN": "पिक्सेल जीव चुनें या फ़ोटो लगाएँ। यह आपके खाते में रहता है।"
          },
          "scene": {
            "kind": "icon",
            "icon": "image"
          }
        },
        {
          "title": {
            "en-US": "Meet Bandi",
            "es-ES": "Conoce a Bandi",
            "fr-FR": "Voici Bandi",
            "de-DE": "Das ist Bandi",
            "it-IT": "Ecco Bandi",
            "pt-BR": "Conheça o Bandi",
            "id-ID": "Kenalan dengan Bandi",
            "ja-JP": "Bandi が登場",
            "ko-KR": "Bandi를 만나보세요",
            "hi-IN": "मिलिए Bandi से"
          },
          "desc": {
            "en-US": "A new pixel mascot stands on your message box and follows what Nyxs does.",
            "es-ES": "Una nueva mascota pixel vive sobre el cuadro de mensaje y sigue a Nyxs.",
            "fr-FR": "Une nouvelle mascotte pixel se tient sur la zone de message et suit Nyxs.",
            "de-DE": "Ein neues Pixel-Maskottchen steht auf dem Eingabefeld und folgt Nyxs.",
            "it-IT": "Una nuova mascotte pixel sta sulla casella dei messaggi e segue Nyxs.",
            "pt-BR": "Um novo mascote pixel fica na caixa de mensagem e acompanha o Nyxs.",
            "id-ID": "Maskot piksel baru berdiri di kotak pesan dan mengikuti kerja Nyxs.",
            "ja-JP": "新しいピクセルのマスコットが入力欄の上で Nyxs の動きに反応します。",
            "ko-KR": "새 픽셀 마스코트가 입력창 위에서 Nyxs의 작업을 따라 합니다.",
            "hi-IN": "नया पिक्सेल मैस्कॉट संदेश बॉक्स पर रहकर Nyxs के साथ चलता है।"
          },
          "scene": {
            "kind": "icon",
            "icon": "sparkles"
          }
        },
        {
          "title": {
            "en-US": "Your full usage",
            "es-ES": "Todo tu uso",
            "fr-FR": "Tout votre usage",
            "de-DE": "Deine ganze Nutzung",
            "it-IT": "Tutto il tuo utilizzo",
            "pt-BR": "Todo o seu uso",
            "id-ID": "Seluruh pemakaianmu",
            "ja-JP": "使用量をすべて表示",
            "ko-KR": "전체 사용량",
            "hi-IN": "आपका पूरा उपयोग"
          },
          "desc": {
            "en-US": "Usage rebuilds your past days from your sessions, by provider and model.",
            "es-ES": "Uso rehace tus días anteriores desde tus sesiones, por proveedor y modelo.",
            "fr-FR": "Utilisation retrace vos jours passés, par fournisseur et par modèle.",
            "de-DE": "Nutzung zeigt frühere Tage aus deinen Sitzungen, nach Anbieter und Modell.",
            "it-IT": "Utilizzo ricostruisce i giorni passati, per provider e per modello.",
            "pt-BR": "O Uso refaz seus dias anteriores a partir das sessões, por provedor e modelo.",
            "id-ID": "Penggunaan menyusun ulang hari-harimu dari sesi, per penyedia dan model.",
            "ja-JP": "過去のセッションから、プロバイダー別・モデル別に使用量を再構成します。",
            "ko-KR": "지난 세션으로 사용량을 제공자와 모델별로 다시 계산합니다.",
            "hi-IN": "उपयोग पिछले दिनों को सत्रों से, प्रदाता और मॉडल के अनुसार फिर बनाता है।"
          },
          "scene": {
            "kind": "icon",
            "icon": "gauge"
          }
        },
        {
          "title": {
            "en-US": "And also",
            "es-ES": "Y además",
            "fr-FR": "Et aussi",
            "de-DE": "Außerdem",
            "it-IT": "E inoltre",
            "pt-BR": "E também",
            "id-ID": "Dan juga",
            "ja-JP": "そのほか",
            "ko-KR": "그 밖에",
            "hi-IN": "और भी"
          },
          "desc": {
            "en-US": "Panels stay put when you switch chats, and errors speak your language.",
            "es-ES": "Los paneles se quedan al cambiar de chat y los errores hablan tu idioma.",
            "fr-FR": "Les panneaux restent quand vous changez de chat ; les erreurs, dans votre langue.",
            "de-DE": "Panels bleiben beim Chatwechsel, Fehler kommen in deiner Sprache.",
            "it-IT": "I pannelli restano quando cambi chat e gli errori sono nella tua lingua.",
            "pt-BR": "Os painéis ficam ao trocar de chat e os erros falam o seu idioma.",
            "id-ID": "Panel tetap saat ganti chat, dan pesan error memakai bahasamu.",
            "ja-JP": "チャットを切り替えてもパネルはそのまま。エラーもあなたの言語で。",
            "ko-KR": "채팅을 바꿔도 패널이 유지되고 오류도 내 언어로 표시됩니다.",
            "hi-IN": "चैट बदलने पर पैनल बने रहते हैं, त्रुटियाँ आपकी भाषा में आती हैं।"
          },
          "scene": {
            "kind": "list",
            "items": [
              {
                "tag": "improved",
                "text": {
                  "en-US": "Each chat keeps its own side panel",
                  "es-ES": "Cada chat conserva su panel lateral",
                  "fr-FR": "Chaque chat garde son panneau",
                  "de-DE": "Jeder Chat behält sein Seitenpanel",
                  "it-IT": "Ogni chat tiene il suo pannello",
                  "pt-BR": "Cada chat mantém seu painel lateral",
                  "id-ID": "Tiap chat menyimpan panel sampingnya",
                  "ja-JP": "チャットごとにサイドパネルを保持",
                  "ko-KR": "채팅마다 사이드 패널 유지",
                  "hi-IN": "हर चैट अपना साइड पैनल रखती है"
                }
              },
              {
                "tag": "fixed",
                "text": {
                  "en-US": "Sign-in errors in your language",
                  "es-ES": "Errores de inicio de sesión en tu idioma",
                  "fr-FR": "Erreurs de connexion dans votre langue",
                  "de-DE": "Anmeldefehler in deiner Sprache",
                  "it-IT": "Errori di accesso nella tua lingua",
                  "pt-BR": "Erros de login no seu idioma",
                  "id-ID": "Error login dalam bahasamu",
                  "ja-JP": "ログインのエラーをあなたの言語で",
                  "ko-KR": "로그인 오류를 내 언어로",
                  "hi-IN": "साइन-इन त्रुटियाँ आपकी भाषा में"
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    version: "0.8.92",
    date: "December 10, 2026",
    fixed: [
      "Music searches and plays YouTube Music on a Mac: Google's sites took Nyxs' browser there for an outdated one.",
      "Voice mode on a Mac finds your Claude Code sign-in, which Claude Code keeps in the macOS Keychain, instead of asking you to sign in.",
      "Google and YouTube no longer say the built-in browser is outdated on a Mac.",
      "A YouTube Music search no longer waits on what only playing a song needs, and its failures are noted in the log.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Music on your Mac", "es-ES": "Música en tu Mac", "fr-FR": "La musique sur Mac", "de-DE": "Musik auf dem Mac",
            "it-IT": "Musica sul tuo Mac", "pt-BR": "Música no seu Mac", "id-ID": "Musik di Mac", "ja-JP": "Mac で音楽",
            "ko-KR": "Mac에서 음악", "hi-IN": "Mac पर संगीत",
          },
          desc: {
            "en-US": "YouTube Music searches and plays on a Mac, as it does on Windows.",
            "es-ES": "YouTube Music busca y reproduce en Mac, igual que en Windows.",
            "fr-FR": "YouTube Music cherche et joue sur Mac, comme sous Windows.",
            "de-DE": "YouTube Music sucht und spielt auf dem Mac wie unter Windows.",
            "it-IT": "YouTube Music cerca e riproduce su Mac, come su Windows.",
            "pt-BR": "O YouTube Music busca e toca no Mac, como no Windows.",
            "id-ID": "YouTube Music mencari dan memutar di Mac, seperti di Windows.",
            "ja-JP": "Mac でも Windows と同じく YouTube Music を検索・再生できます。",
            "ko-KR": "Mac에서도 Windows처럼 YouTube Music을 검색하고 재생합니다.",
            "hi-IN": "Mac पर भी YouTube Music Windows की तरह खोजता और चलाता है।",
          },
          scene: {
            kind: "reactions",
            steps: [
              {
                pose: "celebrate",
                text: {
                  "en-US": "play some lofi", "es-ES": "pon algo de lofi", "fr-FR": "mets du lofi", "de-DE": "spiel etwas lofi",
                  "it-IT": "metti un po' di lofi", "pt-BR": "toca um lofi", "id-ID": "putar lagu lofi", "ja-JP": "lofi をかけて",
                  "ko-KR": "로파이 틀어 줘", "hi-IN": "कुछ lofi चलाओ",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem",
            "it-IT": "E inoltre", "pt-BR": "E também", "id-ID": "Dan juga", "ja-JP": "そのほか",
            "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "Voice mode finds your Claude Code sign-in on a Mac.",
            "es-ES": "El modo de voz encuentra tu sesión de Claude Code en Mac.",
            "fr-FR": "Le mode vocal trouve votre session Claude Code sur Mac.",
            "de-DE": "Der Sprachmodus findet deine Claude-Code-Anmeldung auf dem Mac.",
            "it-IT": "La modalità vocale trova il tuo accesso a Claude Code su Mac.",
            "pt-BR": "O modo de voz encontra seu login do Claude Code no Mac.",
            "id-ID": "Mode suara menemukan login Claude Code-mu di Mac.",
            "ja-JP": "音声モードが Mac の Claude Code のログインを見つけます。",
            "ko-KR": "음성 모드가 Mac의 Claude Code 로그인을 찾습니다.",
            "hi-IN": "वॉइस मोड Mac पर आपका Claude Code साइन-इन ढूँढ लेता है।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "fixed",
                text: {
                  "en-US": "Voice mode on a Mac, no sign-in asked", "es-ES": "Modo de voz en Mac sin pedir sesión",
                  "fr-FR": "Mode vocal sur Mac sans connexion", "de-DE": "Sprachmodus am Mac ohne Anmeldung",
                  "it-IT": "Modalità vocale su Mac senza accesso", "pt-BR": "Modo de voz no Mac sem pedir login",
                  "id-ID": "Mode suara di Mac tanpa diminta login", "ja-JP": "Mac の音声モードでログイン不要に",
                  "ko-KR": "Mac 음성 모드, 로그인 요청 없음", "hi-IN": "Mac पर वॉइस मोड, साइन-इन नहीं माँगता",
                },
              },
              {
                tag: "fixed",
                text: {
                  "en-US": "The Mac browser isn't called outdated", "es-ES": "El navegador del Mac ya no es \"obsoleto\"",
                  "fr-FR": "Le navigateur Mac n'est plus « obsolète »", "de-DE": "Mac-Browser gilt nicht mehr als veraltet",
                  "it-IT": "Il browser del Mac non è più \"obsoleto\"", "pt-BR": "O navegador do Mac não é mais \"antigo\"",
                  "id-ID": "Browser Mac tak lagi disebut usang", "ja-JP": "Mac のブラウザが古いと言われない",
                  "ko-KR": "Mac 브라우저가 구버전으로 안 보임", "hi-IN": "Mac ब्राउज़र अब पुराना नहीं कहलाता",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.91",
    date: "December 10, 2026",
    added: [
      "Koi Pond, Star Chart, Sea Sparkle and the six other animated themes of the theme-examples plugin now move in Nyxs as they do in Claude's app: the koi swim, the stars are charted and the scenes follow your pointer.",
    ],
    improved: [
      "An animated theme shows its still picture until it's ready, pauses while the window is hidden and stays still when your system asks to reduce motion.",
    ],
    fixed: [
      "/custom-theme sakura-drift works on every computer: the published app couldn't install Nyxs' own themes.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Themes that move", "es-ES": "Temas que se mueven", "fr-FR": "Des thèmes animés", "de-DE": "Themes in Bewegung",
            "it-IT": "Temi in movimento", "pt-BR": "Temas que se movem", "id-ID": "Tema yang bergerak", "ja-JP": "動くテーマ",
            "ko-KR": "움직이는 테마", "hi-IN": "चलती थीम",
          },
          desc: {
            "en-US": "Koi Pond, Star Chart and seven more come alive and follow your pointer.",
            "es-ES": "Koi Pond, Star Chart y siete más cobran vida y siguen tu puntero.",
            "fr-FR": "Koi Pond, Star Chart et sept autres s'animent et suivent le pointeur.",
            "de-DE": "Koi Pond, Star Chart und sieben weitere leben und folgen dem Zeiger.",
            "it-IT": "Koi Pond, Star Chart e altri sette si animano e seguono il puntatore.",
            "pt-BR": "Koi Pond, Star Chart e mais sete ganham vida e seguem o ponteiro.",
            "id-ID": "Koi Pond, Star Chart, dan tujuh lainnya hidup dan mengikuti kursor.",
            "ja-JP": "Koi Pond や Star Chart など9つが動き出し、ポインターに反応します。",
            "ko-KR": "Koi Pond, Star Chart 등 9개 테마가 살아 움직이며 포인터를 따라갑니다.",
            "hi-IN": "Koi Pond, Star Chart और सात अन्य थीम चलती हैं और पॉइंटर का पीछा करती हैं।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "think",
                label: {
                  "en-US": "Picking a theme", "es-ES": "Eligiendo tema", "fr-FR": "Choix du thème", "de-DE": "Wählt ein Theme",
                  "it-IT": "Sceglie il tema", "pt-BR": "Escolhendo tema", "id-ID": "Memilih tema", "ja-JP": "テーマを選択中",
                  "ko-KR": "테마 고르는 중", "hi-IN": "थीम चुन रहे",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Koi Pond", "es-ES": "Koi Pond", "fr-FR": "Koi Pond", "de-DE": "Koi Pond",
                  "it-IT": "Koi Pond", "pt-BR": "Koi Pond", "id-ID": "Koi Pond", "ja-JP": "Koi Pond",
                  "ko-KR": "Koi Pond", "hi-IN": "Koi Pond",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem",
            "it-IT": "E inoltre", "pt-BR": "E também", "id-ID": "Dan juga", "ja-JP": "そのほか",
            "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "Sakura Drift works on every computer, and animations rest when hidden.",
            "es-ES": "Sakura Drift funciona en todos los equipos y la animación descansa oculta.",
            "fr-FR": "Sakura Drift marche partout, et l'animation se met en pause cachée.",
            "de-DE": "Sakura Drift läuft überall, und Animationen pausieren im Hintergrund.",
            "it-IT": "Sakura Drift funziona ovunque e l'animazione si ferma se nascosta.",
            "pt-BR": "Sakura Drift funciona em todo computador e a animação pausa oculta.",
            "id-ID": "Sakura Drift jalan di semua komputer, animasi berhenti saat tersembunyi.",
            "ja-JP": "Sakura Drift がどのPCでも動き、非表示中はアニメーションが休みます。",
            "ko-KR": "Sakura Drift가 모든 PC에서 작동하고, 숨겨지면 애니메이션이 쉽니다.",
            "hi-IN": "Sakura Drift हर कंप्यूटर पर चलती है, छिपने पर एनिमेशन रुकता है।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "fixed",
                text: {
                  "en-US": "/custom-theme sakura-drift works everywhere", "es-ES": "/custom-theme sakura-drift funciona en todos",
                  "fr-FR": "/custom-theme sakura-drift marche partout", "de-DE": "/custom-theme sakura-drift läuft überall",
                  "it-IT": "/custom-theme sakura-drift funziona ovunque", "pt-BR": "/custom-theme sakura-drift funciona em todos",
                  "id-ID": "/custom-theme sakura-drift jalan di mana saja", "ja-JP": "/custom-theme sakura-drift がどこでも動作",
                  "ko-KR": "/custom-theme sakura-drift 어디서나 작동", "hi-IN": "/custom-theme sakura-drift हर जगह चलता है",
                },
              },
              {
                tag: "improved",
                text: {
                  "en-US": "Animations pause while the window is hidden", "es-ES": "La animación se pausa con la ventana oculta",
                  "fr-FR": "L'animation se met en pause fenêtre cachée", "de-DE": "Animationen pausieren bei verstecktem Fenster",
                  "it-IT": "L'animazione si ferma a finestra nascosta", "pt-BR": "A animação pausa com a janela oculta",
                  "id-ID": "Animasi berhenti saat jendela tersembunyi", "ja-JP": "ウィンドウ非表示中はアニメーション停止",
                  "ko-KR": "창이 숨겨지면 애니메이션 일시 정지", "hi-IN": "विंडो छिपने पर एनिमेशन रुकता है",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.90",
    date: "December 10, 2026",
    added: [
      "Sakura Drift, a new theme for light windows: cherry boughs in bloom on soft paper, with petals drifting down as you work. Apply it with /custom-theme sakura-drift.",
    ],
    improved: [
      "/custom-theme finds a theme even with a small typo in its name, and its list includes Nyxs' own themes.",
    ],
    fixed: [
      "The themes that come with Nyxs now update along with the app instead of staying at the version first installed.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Sakura Drift theme", "es-ES": "Tema Sakura Drift", "fr-FR": "Thème Sakura Drift", "de-DE": "Theme Sakura Drift",
            "it-IT": "Tema Sakura Drift", "pt-BR": "Tema Sakura Drift", "id-ID": "Tema Sakura Drift", "ja-JP": "テーマ Sakura Drift",
            "ko-KR": "Sakura Drift 테마", "hi-IN": "Sakura Drift थीम",
          },
          desc: {
            "en-US": "Cherry blossoms and falling petals for light windows: /custom-theme sakura-drift.",
            "es-ES": "Cerezos en flor y pétalos que caen, en ventana clara: /custom-theme sakura-drift.",
            "fr-FR": "Cerisiers en fleurs et pétales qui tombent : /custom-theme sakura-drift.",
            "de-DE": "Kirschblüten und fallende Blätter, hell: /custom-theme sakura-drift.",
            "it-IT": "Ciliegi in fiore e petali che cadono: /custom-theme sakura-drift.",
            "pt-BR": "Cerejeiras em flor e pétalas caindo: /custom-theme sakura-drift.",
            "id-ID": "Bunga sakura dan kelopak berguguran: /custom-theme sakura-drift.",
            "ja-JP": "桜の枝と舞う花びらの明るいテーマ。/custom-theme sakura-drift",
            "ko-KR": "벚꽃과 흩날리는 꽃잎의 밝은 테마. /custom-theme sakura-drift",
            "hi-IN": "चेरी के फूल और गिरती पंखुड़ियाँ: /custom-theme sakura-drift",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "think",
                label: {
                  "en-US": "Picking a theme", "es-ES": "Eligiendo tema", "fr-FR": "Choix du thème", "de-DE": "Wählt ein Theme",
                  "it-IT": "Sceglie il tema", "pt-BR": "Escolhendo tema", "id-ID": "Memilih tema", "ja-JP": "テーマを選択中",
                  "ko-KR": "테마 고르는 중", "hi-IN": "थीम चुन रहे",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Sakura Drift", "es-ES": "Sakura Drift", "fr-FR": "Sakura Drift", "de-DE": "Sakura Drift",
                  "it-IT": "Sakura Drift", "pt-BR": "Sakura Drift", "id-ID": "Sakura Drift", "ja-JP": "Sakura Drift",
                  "ko-KR": "Sakura Drift", "hi-IN": "Sakura Drift",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem",
            "it-IT": "E inoltre", "pt-BR": "E também", "id-ID": "Dan juga", "ja-JP": "そのほか",
            "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "Typos in theme names forgiven, and themes that update with the app.",
            "es-ES": "Los nombres de tema con erratas funcionan y los temas se actualizan con la app.",
            "fr-FR": "Les fautes dans les noms de thème passent, et les thèmes suivent l'app.",
            "de-DE": "Tippfehler im Theme-Namen klappen, Themes werden mit aktualisiert.",
            "it-IT": "I nomi dei temi con refusi funzionano e i temi si aggiornano con l'app.",
            "pt-BR": "Nomes de tema com erro de digitação funcionam e os temas se atualizam.",
            "id-ID": "Salah ketik nama tema tetap jalan, dan tema ikut diperbarui.",
            "ja-JP": "テーマ名の打ち間違いも通り、テーマはアプリと一緒に更新。",
            "ko-KR": "테마 이름 오타도 통하고, 테마가 앱과 함께 업데이트됩니다.",
            "hi-IN": "थीम नाम की टाइपो चल जाती है, और थीम ऐप के साथ अपडेट होती हैं।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "improved",
                text: {
                  "en-US": "/custom-theme forgives a typo in the name", "es-ES": "/custom-theme acepta erratas en el nombre",
                  "fr-FR": "/custom-theme accepte une faute de frappe", "de-DE": "/custom-theme verzeiht Tippfehler",
                  "it-IT": "/custom-theme accetta un refuso nel nome", "pt-BR": "/custom-theme aceita erro de digitação",
                  "id-ID": "/custom-theme menerima salah ketik", "ja-JP": "/custom-theme が打ち間違いを許容",
                  "ko-KR": "/custom-theme가 오타를 허용", "hi-IN": "/custom-theme टाइपो स्वीकार करता है",
                },
              },
              {
                tag: "fixed",
                text: {
                  "en-US": "Nyxs' themes update with the app", "es-ES": "Los temas de Nyxs se actualizan con la app",
                  "fr-FR": "Les thèmes de Nyxs suivent l'app", "de-DE": "Nyxs-Themes werden mit aktualisiert",
                  "it-IT": "I temi di Nyxs si aggiornano con l'app", "pt-BR": "Os temas do Nyxs se atualizam com o app",
                  "id-ID": "Tema Nyxs ikut diperbarui", "ja-JP": "Nyxs のテーマがアプリと共に更新",
                  "ko-KR": "Nyxs 테마가 앱과 함께 업데이트", "hi-IN": "Nyxs थीम ऐप के साथ अपडेट होती हैं",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.89",
    date: "December 9, 2026",
    added: [
      "Agents can make pictures in the chat with your OpenAI or Google key, and the pictures Codex and Antigravity make with their own tools show up too, with a canvas that shows the picture being made.",
      "Any picture an agent points to, on the web or on your computer, shows in the chat: click it to see it large, or hover it to download it.",
      "Settings › Usage and limits shows your tokens by day, provider and model, what they would cost at API prices, and how much of each connected plan is left, updated live; the account menu opens it too.",
      "A WhatsApp connector: link your phone with a QR code and the agent can read your chats and reply, asking you before every message it sends.",
      "New accounts get a short welcome that sets your language, profile, look and tools, and your name, work and instructions now guide every agent.",
    ],
    improved: [
      "Appearance in Settings › General is now picked from cards that preview each theme.",
      "The API-equivalent cost now prices most providers and models, custom endpoints included, with prices updated every day.",
      "A connector that can't connect explains why on its own page, with Reconnect, instead of warning in every reply.",
      "The Windows installer and the Mac disk image now wear Nyxs' night-sky look.",
      "Right-clicking the app no longer opens the browser's page menu.",
    ],
    fixed: [
      "Claude Code's one-hour cache writes are priced at their real rate in the cost.",
      "A connector added while its server was tested locally no longer keeps pointing at that test server.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Pictures in the chat", "es-ES": "Imágenes en el chat", "fr-FR": "Images dans le chat", "de-DE": "Bilder im Chat",
            "it-IT": "Immagini nella chat", "pt-BR": "Imagens no chat", "id-ID": "Gambar di obrolan", "ja-JP": "チャットに画像",
            "ko-KR": "채팅 속 이미지", "hi-IN": "चैट में तस्वीरें",
          },
          desc: {
            "en-US": "Agents make pictures and show any image; hover one to download it.",
            "es-ES": "Los agentes crean imágenes y muestran cualquiera; pasa el ratón para descargarla.",
            "fr-FR": "Les agents créent des images et en affichent ; survolez-en une pour la télécharger.",
            "de-DE": "Agenten erstellen Bilder und zeigen sie an; zum Laden mit der Maus darauf.",
            "it-IT": "Gli agenti creano immagini e le mostrano; passaci sopra per scaricarle.",
            "pt-BR": "Os agentes criam imagens e mostram qualquer uma; passe o mouse para baixar.",
            "id-ID": "Agen membuat gambar dan menampilkannya; arahkan kursor untuk mengunduh.",
            "ja-JP": "エージェントが画像を作って表示。カーソルを合わせて保存できます。",
            "ko-KR": "에이전트가 이미지를 만들고 보여 줍니다. 마우스를 올려 저장하세요.",
            "hi-IN": "एजेंट तस्वीरें बनाते और दिखाते हैं; माउस ले जाकर डाउनलोड करें।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "code",
                label: {
                  "en-US": "Making a picture", "es-ES": "Creando imagen", "fr-FR": "Crée une image", "de-DE": "Malt ein Bild",
                  "it-IT": "Crea un'immagine", "pt-BR": "Criando imagem", "id-ID": "Membuat gambar", "ja-JP": "画像を作成中",
                  "ko-KR": "이미지 만드는 중", "hi-IN": "तस्वीर बन रही",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Picture ready", "es-ES": "Imagen lista", "fr-FR": "Image prête", "de-DE": "Bild fertig",
                  "it-IT": "Immagine pronta", "pt-BR": "Imagem pronta", "id-ID": "Gambar siap", "ja-JP": "画像が完成",
                  "ko-KR": "이미지 완성", "hi-IN": "तस्वीर तैयार",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Usage and limits", "es-ES": "Uso y límites", "fr-FR": "Usage et limites", "de-DE": "Nutzung und Limits",
            "it-IT": "Utilizzo e limiti", "pt-BR": "Uso e limites", "id-ID": "Pemakaian & batas", "ja-JP": "使用量と上限",
            "ko-KR": "사용량과 한도", "hi-IN": "उपयोग और सीमाएँ",
          },
          desc: {
            "en-US": "Tokens by day and model, their API cost and your plans' limits, live.",
            "es-ES": "Tokens por día y modelo, su coste por API y los límites de tus planes, al momento.",
            "fr-FR": "Jetons par jour et modèle, leur coût API et les limites de vos forfaits, en direct.",
            "de-DE": "Tokens pro Tag und Modell, ihr API-Preis und deine Tariflimits, live.",
            "it-IT": "Token per giorno e modello, costo API e limiti dei tuoi piani, in tempo reale.",
            "pt-BR": "Tokens por dia e modelo, o custo por API e os limites dos seus planos, ao vivo.",
            "id-ID": "Token per hari dan model, biaya API, dan batas paketmu, langsung.",
            "ja-JP": "日別・モデル別のトークン、API換算の費用、プランの上限をリアルタイムで。",
            "ko-KR": "일별·모델별 토큰, API 비용, 요금제 한도를 실시간으로.",
            "hi-IN": "दिन और मॉडल के टोकन, API लागत और प्लान की सीमाएँ, तुरंत।",
          },
          scene: { kind: "icon", icon: "gauge" },
        },
        {
          title: {
            "en-US": "WhatsApp connector", "es-ES": "Conector de WhatsApp", "fr-FR": "Connecteur WhatsApp", "de-DE": "WhatsApp-Connector",
            "it-IT": "Connettore WhatsApp", "pt-BR": "Conector do WhatsApp", "id-ID": "Konektor WhatsApp", "ja-JP": "WhatsApp コネクタ",
            "ko-KR": "WhatsApp 커넥터", "hi-IN": "WhatsApp कनेक्टर",
          },
          desc: {
            "en-US": "Link your phone and the agent reads your chats; it asks before each reply.",
            "es-ES": "Vincula tu móvil y el agente lee tus chats; te pregunta antes de cada respuesta.",
            "fr-FR": "Liez votre téléphone : l'agent lit vos discussions et demande avant de répondre.",
            "de-DE": "Handy koppeln: der Agent liest Chats und fragt vor jeder Antwort.",
            "it-IT": "Collega il telefono: l'agente legge le chat e chiede prima di rispondere.",
            "pt-BR": "Vincule o celular: o agente lê suas conversas e pergunta antes de responder.",
            "id-ID": "Tautkan ponsel: agen membaca obrolan dan bertanya sebelum membalas.",
            "ja-JP": "スマホを連携するとチャットを読み、返信の前に毎回確認します。",
            "ko-KR": "휴대폰을 연결하면 채팅을 읽고, 답장 전마다 물어봅니다.",
            "hi-IN": "फ़ोन जोड़ें: एजेंट चैट पढ़ता है और हर जवाब से पहले पूछता है।",
          },
          scene: {
            kind: "reply",
            quote: {
              "en-US": "Are we still on for 5 pm?", "es-ES": "¿Seguimos a las 5?", "fr-FR": "Toujours ok pour 17 h ?", "de-DE": "Bleibt es bei 17 Uhr?",
              "it-IT": "Confermi per le 17?", "pt-BR": "Ainda às 17h?", "id-ID": "Jadi jam 5 sore?", "ja-JP": "17時のままで大丈夫？",
              "ko-KR": "5시 그대로죠?", "hi-IN": "क्या 5 बजे ही मिलेंगे?",
            },
          },
        },
        {
          title: {
            "en-US": "A new welcome", "es-ES": "Nueva bienvenida", "fr-FR": "Nouvel accueil", "de-DE": "Neuer Empfang",
            "it-IT": "Nuovo benvenuto", "pt-BR": "Nova boas-vindas", "id-ID": "Sambutan baru", "ja-JP": "新しいようこそ画面",
            "ko-KR": "새 환영 화면", "hi-IN": "नया स्वागत",
          },
          desc: {
            "en-US": "Set your language, profile and look once; your profile guides every agent.",
            "es-ES": "Elige idioma, perfil y aspecto una vez; tu perfil guía a todos los agentes.",
            "fr-FR": "Choisissez langue, profil et style une fois ; votre profil guide chaque agent.",
            "de-DE": "Sprache, Profil und Look einmal wählen; dein Profil leitet jeden Agenten.",
            "it-IT": "Scegli lingua, profilo e aspetto una volta; il profilo guida ogni agente.",
            "pt-BR": "Escolha idioma, perfil e visual uma vez; seu perfil guia todos os agentes.",
            "id-ID": "Atur bahasa, profil, dan tampilan sekali; profilmu memandu tiap agen.",
            "ja-JP": "言語・プロフィール・見た目を一度設定。プロフィールが全エージェントの指針に。",
            "ko-KR": "언어·프로필·모양을 한 번 정하면 프로필이 모든 에이전트를 안내합니다.",
            "hi-IN": "भाषा, प्रोफ़ाइल और रूप एक बार चुनें; प्रोफ़ाइल हर एजेंट को राह दिखाती है।",
          },
          scene: { kind: "mascot", steps: [{ pose: "wave" }] },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem",
            "it-IT": "E inoltre", "pt-BR": "E também", "id-ID": "Dan juga", "ja-JP": "そのほか",
            "ko-KR": "그리고", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "Theme cards in Settings and connectors that explain why they failed.",
            "es-ES": "Tarjetas de tema en Ajustes y conectores que explican por qué fallan.",
            "fr-FR": "Cartes de thème dans Réglages et connecteurs qui expliquent leurs erreurs.",
            "de-DE": "Theme-Karten in den Einstellungen; Connectoren erklären Fehler.",
            "it-IT": "Schede dei temi nelle Impostazioni e connettori che spiegano gli errori.",
            "pt-BR": "Cartões de tema nos Ajustes e conectores que explicam por que falham.",
            "id-ID": "Kartu tema di Pengaturan dan konektor yang menjelaskan kegagalannya.",
            "ja-JP": "設定のテーマカードと、失敗理由を示すコネクタ。",
            "ko-KR": "설정의 테마 카드와 실패 이유를 알려 주는 커넥터.",
            "hi-IN": "सेटिंग्स में थीम कार्ड और विफलता का कारण बताने वाले कनेक्टर।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "improved",
                text: {
                  "en-US": "Pick a theme from cards that preview it", "es-ES": "Elige el tema con tarjetas de vista previa",
                  "fr-FR": "Choisissez le thème avec des aperçus", "de-DE": "Theme per Vorschaukarte wählen",
                  "it-IT": "Scegli il tema da schede con anteprima", "pt-BR": "Escolha o tema em cartões com prévia",
                  "id-ID": "Pilih tema dari kartu pratinjau", "ja-JP": "プレビュー付きカードでテーマを選択",
                  "ko-KR": "미리보기 카드로 테마 선택", "hi-IN": "पूर्वावलोकन कार्ड से थीम चुनें",
                },
              },
              {
                tag: "fixed",
                text: {
                  "en-US": "Connectors no longer warn in every reply", "es-ES": "Los conectores ya no avisan en cada respuesta",
                  "fr-FR": "Les connecteurs n'alertent plus à chaque réponse", "de-DE": "Connectoren warnen nicht mehr ständig",
                  "it-IT": "I connettori non avvisano più a ogni risposta", "pt-BR": "Conectores não avisam mais em cada resposta",
                  "id-ID": "Konektor tak lagi memberi peringatan tiap balasan", "ja-JP": "コネクタが毎回警告しなくなりました",
                  "ko-KR": "커넥터가 매 답변마다 경고하지 않음", "hi-IN": "कनेक्टर अब हर जवाब में चेतावनी नहीं देते",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.88",
    date: "December 9, 2026",
    improved: [
      "The video player plays realistic 3D scenes much more smoothly, and a cut to a new shot shows it at once.",
      "Editing a scene updates it in the player without reloading the page.",
      "Renders and frame reviews of 3D videos open only as many browser tabs as the free memory allows.",
    ],
    fixed: [
      "3D shots no longer stay black in the player until their next cut, or after the agent edits a scene.",
      "After an update, files the new version removed no longer end up in the video engine.",
    ],
  },
  {
    version: "0.8.87",
    date: "December 9, 2026",
    added: [
      "Videos can be made in a realistic 3D world: a photographed sky that follows the time of day, real textures, scanned trees and plants, real cars, buses and trucks, dogs, cats and birds, food, crops, and effects like fire, smoke and fireworks, while your characters stay drawn in 3D.",
      "A shared library keeps every 3D model, texture and sky once for all your projects; the video agent searches it first, then Poly Haven and Sketchfab, and keeps what it downloads for the next video.",
      "A video's YouTube description credits, on its own, the CC BY models the video shows.",
      "Characters can hold any 3D object with a natural grip, rest a foot on a step or a plank, and wear accessories such as a moustache that moves with the voice.",
    ],
    improved: [
      "The flat card characters are now 3D figures that keep the same design.",
      "Directed scenes turn characters to face whoever they look at, warn when someone talks with their back to the camera, and keep the camera out of places it shouldn't enter.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Realistic 3D videos", "es-ES": "Vídeos 3D realistas", "fr-FR": "Vidéos 3D réalistes", "de-DE": "Realistische 3D-Videos",
            "it-IT": "Video 3D realistici", "pt-BR": "Vídeos 3D realistas", "id-ID": "Video 3D realistis", "ja-JP": "リアルな3D動画",
            "ko-KR": "사실적인 3D 영상", "hi-IN": "असली जैसे 3D वीडियो",
          },
          desc: {
            "en-US": "Real sky, trees, cars, animals and fire, with your characters still drawn in 3D.",
            "es-ES": "Cielo, árboles, coches, animales y fuego reales; tus personajes siguen dibujados en 3D.",
            "fr-FR": "Ciel, arbres, voitures, animaux et feu réels ; vos personnages restent dessinés en 3D.",
            "de-DE": "Echter Himmel, Bäume, Autos, Tiere und Feuer; deine Figuren bleiben gezeichnet.",
            "it-IT": "Cielo, alberi, auto, animali e fuoco reali; i personaggi restano disegnati in 3D.",
            "pt-BR": "Céu, árvores, carros, animais e fogo reais; seus personagens seguem desenhados em 3D.",
            "id-ID": "Langit, pohon, mobil, hewan, dan api yang nyata; tokohmu tetap digambar 3D.",
            "ja-JP": "本物のような空、木、車、動物、炎。キャラクターは3Dの絵のままです。",
            "ko-KR": "실제 같은 하늘, 나무, 자동차, 동물, 불. 캐릭터는 그대로 3D 그림입니다.",
            "hi-IN": "असली जैसा आसमान, पेड़, गाड़ियां, जानवर और आग; किरदार 3D चित्र ही रहते हैं।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "search",
                label: {
                  "en-US": "Picking a tree", "es-ES": "Elige un árbol", "fr-FR": "Choisit un arbre", "de-DE": "Wählt einen Baum",
                  "it-IT": "Sceglie un albero", "pt-BR": "Escolhe a árvore", "id-ID": "Memilih pohon", "ja-JP": "木を選んでいます",
                  "ko-KR": "나무를 고르는 중", "hi-IN": "पेड़ चुन रहा है",
                },
              },
              {
                pose: "code",
                label: {
                  "en-US": "Lighting the sky", "es-ES": "Ilumina el cielo", "fr-FR": "Éclaire le ciel", "de-DE": "Setzt das Licht",
                  "it-IT": "Accende il cielo", "pt-BR": "Ilumina o céu", "id-ID": "Mengatur cahaya", "ja-JP": "空を照らしています",
                  "ko-KR": "하늘을 밝히는 중", "hi-IN": "रोशनी सेट कर रहा",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Rendered in 2K", "es-ES": "Listo en 2K", "fr-FR": "Prêt en 2K", "de-DE": "Fertig in 2K",
                  "it-IT": "Pronto in 2K", "pt-BR": "Pronto em 2K", "id-ID": "Selesai dalam 2K", "ja-JP": "2Kで完成",
                  "ko-KR": "2K로 완성", "hi-IN": "2K में तैयार",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "A library of 3D models", "es-ES": "Biblioteca de modelos 3D", "fr-FR": "Une bibliothèque 3D", "de-DE": "3D-Modell-Bibliothek",
            "it-IT": "Libreria di modelli 3D", "pt-BR": "Biblioteca de modelos 3D", "id-ID": "Pustaka model 3D", "ja-JP": "3Dモデルのライブラリ",
            "ko-KR": "3D 모델 라이브러리", "hi-IN": "3D मॉडल लाइब्रेरी",
          },
          desc: {
            "en-US": "The agent reuses saved models, finds missing ones online and keeps them for next time.",
            "es-ES": "El agente reutiliza los modelos guardados, busca en internet los que faltan y los guarda.",
            "fr-FR": "L'agent réutilise vos modèles, trouve en ligne ceux qui manquent et les garde.",
            "de-DE": "Der Agent nutzt gespeicherte Modelle, sucht fehlende online und behält sie.",
            "it-IT": "L'agente riusa i modelli salvati, cerca online quelli mancanti e li conserva.",
            "pt-BR": "O agente reusa os modelos salvos, busca online os que faltam e os guarda.",
            "id-ID": "Agen memakai ulang model tersimpan, mencari yang kurang daring, lalu menyimpannya.",
            "ja-JP": "保存済みのモデルを再利用し、足りないものはネットで探して保存します。",
            "ko-KR": "저장된 모델을 다시 쓰고, 없는 모델은 온라인에서 찾아 저장합니다.",
            "hi-IN": "एजेंट सहेजे मॉडल दोबारा इस्तेमाल करता है, बाकी ऑनलाइन ढूंढकर सहेजता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "search",
                label: {
                  "en-US": "Searching models", "es-ES": "Busca modelos", "fr-FR": "Cherche un modèle", "de-DE": "Sucht Modelle",
                  "it-IT": "Cerca modelli", "pt-BR": "Busca modelos", "id-ID": "Mencari model", "ja-JP": "モデルを検索中",
                  "ko-KR": "모델 검색 중", "hi-IN": "मॉडल खोज रहा है",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Saved for later", "es-ES": "Guardado", "fr-FR": "Enregistré", "de-DE": "Gespeichert",
                  "it-IT": "Salvato", "pt-BR": "Salvo", "id-ID": "Tersimpan", "ja-JP": "保存しました",
                  "ko-KR": "저장됨", "hi-IN": "सहेज लिया",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "2 more changes in this version.", "es-ES": "2 cambios más en esta versión.", "fr-FR": "2 autres changements dans cette version.",
            "de-DE": "2 weitere Änderungen in dieser Version.", "it-IT": "Altre 2 novità in questa versione.", "pt-BR": "Mais 2 mudanças nesta versão.",
            "id-ID": "2 perubahan lain di versi ini.", "ja-JP": "このバージョンのその他の変更2つ。", "ko-KR": "이번 버전의 다른 변경 2가지.", "hi-IN": "इस संस्करण में 2 और बदलाव।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "new",
                text: {
                  "en-US": "YouTube descriptions credit the CC BY models a video shows.",
                  "es-ES": "La descripción de YouTube cita los modelos CC BY.",
                  "fr-FR": "La description YouTube crédite les modèles CC BY de la vidéo.",
                  "de-DE": "YouTube-Beschreibungen nennen die CC-BY-Modelle des Videos.",
                  "it-IT": "La descrizione YouTube cita i modelli CC BY del video.",
                  "pt-BR": "A descrição do YouTube credita os modelos CC BY do vídeo.",
                  "id-ID": "Deskripsi YouTube mencantumkan kredit model CC BY di video.",
                  "ja-JP": "YouTubeの説明に動画のCC BYモデルのクレジットを入れます。",
                  "ko-KR": "YouTube 설명에 영상 속 CC BY 모델 출처를 넣습니다.",
                  "hi-IN": "YouTube विवरण में वीडियो के CC BY मॉडलों का श्रेय जुड़ता है।",
                },
              },
              {
                tag: "new",
                text: {
                  "en-US": "Codex can use your connectors, and asks before sending.",
                  "es-ES": "Codex usa tus conectores y pregunta antes de enviar algo.",
                  "fr-FR": "Codex utilise vos connecteurs et demande avant d'envoyer.",
                  "de-DE": "Codex nutzt deine Konnektoren und fragt vor dem Senden.",
                  "it-IT": "Codex usa i tuoi connettori e chiede prima di inviare.",
                  "pt-BR": "O Codex usa seus conectores e pergunta antes de enviar.",
                  "id-ID": "Codex memakai konektormu dan bertanya sebelum mengirim.",
                  "ja-JP": "Codexがコネクタを使い、送信前に確認します。",
                  "ko-KR": "Codex가 커넥터를 쓰고, 보내기 전에 물어봅니다.",
                  "hi-IN": "Codex आपके कनेक्टर चलाता है और भेजने से पहले पूछता है।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.86",
    date: "December 8, 2026",
    added: [
      "Codex can use your connectors (Gmail, The New Pipeline and the rest), and asks before a tool sends or changes something, like the other agents.",
    ],
    improved: [
      "A connector's new tools show up within half an hour, without restarting the app.",
      "A tool that sends something, like an email or an invitation, always asks before it runs unless permissions are skipped, and its card no longer offers Always allow.",
    ],
    fixed: [
      "Claude Code, Codex and Grok accounts no longer sign themselves out: Nyxs lets Codex finish renewing its sign-in, never puts an older copy of an account back, and two open copies of Nyxs no longer renew the same sign-in at once.",
      "Fireworks no longer cover the window when a reply says \"merged\" unless you set a theme with /custom-theme; /fireworks auto on brings them back without one.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Connectors in Codex", "es-ES": "Conectores en Codex", "fr-FR": "Connecteurs dans Codex", "de-DE": "Konnektoren in Codex",
            "it-IT": "Connettori in Codex", "pt-BR": "Conectores no Codex", "id-ID": "Konektor di Codex", "ja-JP": "Codex でコネクタ",
            "ko-KR": "Codex에서 커넥터", "hi-IN": "Codex में कनेक्टर",
          },
          desc: {
            "en-US": "Codex can use Gmail, The New Pipeline and more, and asks before sending.",
            "es-ES": "Codex usa Gmail, The New Pipeline y más, y pregunta antes de enviar algo.",
            "fr-FR": "Codex utilise Gmail, The New Pipeline et plus, et demande avant d'envoyer.",
            "de-DE": "Codex nutzt Gmail, The New Pipeline und mehr und fragt vor dem Senden.",
            "it-IT": "Codex usa Gmail, The New Pipeline e altro, e chiede prima di inviare.",
            "pt-BR": "O Codex usa Gmail, The New Pipeline e mais, e pergunta antes de enviar.",
            "id-ID": "Codex memakai Gmail, The New Pipeline, dan lainnya, dan bertanya sebelum mengirim.",
            "ja-JP": "Codex で Gmail や The New Pipeline などを使え、送信前に確認します。",
            "ko-KR": "Codex가 Gmail, The New Pipeline 등을 쓰고, 보내기 전에 물어봅니다.",
            "hi-IN": "Codex अब Gmail, The New Pipeline आदि चलाता है और भेजने से पहले पूछता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "search",
                label: {
                  "en-US": "Reading email", "es-ES": "Leyendo correo", "fr-FR": "Lit le courriel", "de-DE": "Liest E-Mail",
                  "it-IT": "Legge la posta", "pt-BR": "Lendo e-mail", "id-ID": "Membaca email", "ja-JP": "メールを確認中",
                  "ko-KR": "메일 읽는 중", "hi-IN": "ईमेल पढ़ रहा है",
                },
              },
              {
                pose: "think",
                label: {
                  "en-US": "Asks to send", "es-ES": "Pide permiso", "fr-FR": "Demande l'accord", "de-DE": "Fragt vorher",
                  "it-IT": "Chiede prima", "pt-BR": "Pede permissão", "id-ID": "Minta izin", "ja-JP": "送信前に確認",
                  "ko-KR": "보내기 전 확인", "hi-IN": "पहले पूछता है",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "2 improvements in this version.", "es-ES": "2 mejoras en esta versión.", "fr-FR": "2 améliorations dans cette version.",
            "de-DE": "2 Verbesserungen in dieser Version.", "it-IT": "2 miglioramenti in questa versione.", "pt-BR": "2 melhorias nesta versão.",
            "id-ID": "2 peningkatan di versi ini.", "ja-JP": "このバージョンの改善点は2つ。", "ko-KR": "이번 버전의 개선 사항 2가지.", "hi-IN": "इस संस्करण में 2 सुधार।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "improved",
                text: {
                  "en-US": "A connector's new tools show up without restarting.",
                  "es-ES": "Las herramientas nuevas de un conector aparecen sin reiniciar.",
                  "fr-FR": "Les nouveaux outils d'un connecteur, sans redémarrer.",
                  "de-DE": "Neue Tools eines Konnektors erscheinen ohne Neustart.",
                  "it-IT": "I nuovi strumenti di un connettore compaiono senza riavviare.",
                  "pt-BR": "Ferramentas novas de um conector aparecem sem reiniciar.",
                  "id-ID": "Alat baru konektor muncul tanpa memulai ulang.",
                  "ja-JP": "コネクタの新しいツールが再起動なしで使えます。",
                  "ko-KR": "커넥터의 새 도구가 재시작 없이 나타납니다.",
                  "hi-IN": "कनेक्टर के नए टूल बिना रीस्टार्ट के दिखते हैं।",
                },
              },
              {
                tag: "improved",
                text: {
                  "en-US": "Sending an email always asks first.",
                  "es-ES": "Enviar un correo siempre pide permiso antes.",
                  "fr-FR": "Envoyer un e-mail demande toujours l'accord avant.",
                  "de-DE": "Eine E-Mail zu senden fragt immer zuerst.",
                  "it-IT": "Inviare un'email chiede sempre prima il permesso.",
                  "pt-BR": "Enviar um e-mail sempre pede permissão antes.",
                  "id-ID": "Mengirim email selalu meminta izin dulu.",
                  "ja-JP": "メール送信は必ず事前に確認します。",
                  "ko-KR": "메일 보내기 전에는 항상 확인합니다.",
                  "hi-IN": "ईमेल भेजने से पहले हमेशा पूछा जाता है।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.85",
    date: "December 8, 2026",
    fixed: [
      "On a Mac, signing in to Claude Code, adding another account, or signing in to Codex or Grok opens Terminal again, even where Nyxs was never allowed to control Terminal.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Sign-in fixed on Mac", "es-ES": "Inicio de sesión en Mac", "fr-FR": "Connexion réparée sur Mac", "de-DE": "Mac-Anmeldung repariert",
            "it-IT": "Accesso su Mac sistemato", "pt-BR": "Login no Mac corrigido", "id-ID": "Login di Mac diperbaiki", "ja-JP": "Mac のサインインを修正",
            "ko-KR": "Mac 로그인 수정", "hi-IN": "Mac पर साइन-इन ठीक",
          },
          desc: {
            "en-US": "On a Mac, Claude Code's sign-in opens Terminal again, with no extra permission.",
            "es-ES": "En Mac, iniciar sesión en Claude Code vuelve a abrir la Terminal sin pedir permisos.",
            "fr-FR": "Sur Mac, la connexion à Claude Code rouvre le Terminal sans autorisation de plus.",
            "de-DE": "Am Mac öffnet die Anmeldung bei Claude Code wieder das Terminal, ohne Extra-Rechte.",
            "it-IT": "Su Mac, l'accesso a Claude Code riapre il Terminale senza permessi aggiuntivi.",
            "pt-BR": "No Mac, entrar no Claude Code volta a abrir o Terminal, sem permissões extras.",
            "id-ID": "Di Mac, masuk ke Claude Code kembali membuka Terminal tanpa izin tambahan.",
            "ja-JP": "Mac で Claude Code にサインインすると、追加の許可なしでターミナルが開きます。",
            "ko-KR": "Mac에서 Claude Code 로그인 시 추가 권한 없이 터미널이 다시 열립니다.",
            "hi-IN": "Mac पर Claude Code में साइन-इन अब बिना अतिरिक्त अनुमति के Terminal खोलता है।",
          },
          scene: {
            kind: "terminal",
            lines: [
              { kind: "cmd", text: "claude auth login" },
              { kind: "out", text: "Opening browser to sign in…" },
              { kind: "ok", text: "Signed in to Claude" },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.84",
    date: "December 8, 2026",
    added: [
      "The New Pipeline joins the connectors: sign in with your work email, approve it in The New Pipeline, and ask about your cases from the chat.",
    ],
    fixed: [
      "The built-in browser no longer opens a tab several times over the chat, and moving your profile into it takes seconds instead of half a minute.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "The New Pipeline", "es-ES": "The New Pipeline", "fr-FR": "The New Pipeline", "de-DE": "The New Pipeline",
            "it-IT": "The New Pipeline", "pt-BR": "The New Pipeline", "id-ID": "The New Pipeline", "ja-JP": "The New Pipeline",
            "ko-KR": "The New Pipeline", "hi-IN": "The New Pipeline",
          },
          desc: {
            "en-US": "Connect it with your work email and ask about your cases from the chat.",
            "es-ES": "Conéctalo con tu correo de trabajo y pregunta por tus casos desde el chat.",
            "fr-FR": "Connectez-le avec votre e-mail pro et interrogez vos dossiers dans le chat.",
            "de-DE": "Mit der Arbeits-E-Mail verbinden und im Chat nach deinen Fällen fragen.",
            "it-IT": "Collegalo con l'email di lavoro e chiedi dei tuoi casi dalla chat.",
            "pt-BR": "Conecte com seu e-mail de trabalho e pergunte sobre seus casos no chat.",
            "id-ID": "Hubungkan dengan email kerja dan tanyakan kasus Anda dari chat.",
            "ja-JP": "仕事用メールで接続し、チャットから案件について質問できます。",
            "ko-KR": "업무용 이메일로 연결하고 채팅에서 사건을 물어보세요.",
            "hi-IN": "काम के ईमेल से जोड़ें और चैट से अपने केस पूछें।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "search",
                label: {
                  "en-US": "Reading cases", "es-ES": "Leyendo casos", "fr-FR": "Lit les dossiers", "de-DE": "Liest Fälle",
                  "it-IT": "Legge i casi", "pt-BR": "Lendo casos", "id-ID": "Membaca kasus", "ja-JP": "案件を確認中",
                  "ko-KR": "사건 확인 중", "hi-IN": "केस पढ़ रहा है",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "98 cases", "es-ES": "98 casos", "fr-FR": "98 dossiers", "de-DE": "98 Fälle",
                  "it-IT": "98 casi", "pt-BR": "98 casos", "id-ID": "98 kasus", "ja-JP": "98 件",
                  "ko-KR": "사건 98건", "hi-IN": "98 केस",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "1 fix in this version.", "es-ES": "1 arreglo en esta versión.", "fr-FR": "1 correction dans cette version.",
            "de-DE": "1 Korrektur in dieser Version.", "it-IT": "1 correzione in questa versione.", "pt-BR": "1 correção nesta versão.",
            "id-ID": "1 perbaikan di versi ini.", "ja-JP": "このバージョンの修正は1つ。", "ko-KR": "이번 버전의 수정 사항 1가지.", "hi-IN": "इस संस्करण में 1 सुधार।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "fixed",
                text: {
                  "en-US": "The built-in browser no longer opens a tab twice.",
                  "es-ES": "El navegador integrado ya no abre una pestaña dos veces.",
                  "fr-FR": "Le navigateur intégré n'ouvre plus un onglet en double.",
                  "de-DE": "Der eingebaute Browser öffnet Tabs nicht mehr doppelt.",
                  "it-IT": "Il browser integrato non apre più una scheda due volte.",
                  "pt-BR": "O navegador integrado não abre mais uma aba duas vezes.",
                  "id-ID": "Browser bawaan tidak lagi membuka tab dua kali.",
                  "ja-JP": "内蔵ブラウザがタブを二重に開かなくなりました。",
                  "ko-KR": "내장 브라우저가 탭을 두 번 열지 않습니다.",
                  "hi-IN": "बिल्ट-इन ब्राउज़र अब टैब दो बार नहीं खोलता।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.83",
    date: "December 7, 2026",
    added: [
      "Going back to an earlier message also undoes the file changes made by the commands of Claude Code, Codex and other CLI agents.",
      "Claude Code chats suggest your next message even when Claude Code holds its own suggestion back.",
    ],
    improved: [
      "The built-in browser shares the app's WebView2 instead of starting its own, so it uses less memory and shows as one group in Task Manager; your sessions and saved passwords move with it.",
      "While you dictate, the dots in the chat box glow in a band of colours.",
      "A plugin's page only shows Update when there's a newer version.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Rewind undoes commands", "es-ES": "Deshacer también comandos", "fr-FR": "Retour arrière complet", "de-DE": "Befehle rückgängig",
            "it-IT": "Annulla anche i comandi", "pt-BR": "Voltar desfaz comandos", "id-ID": "Batalkan perintah juga", "ja-JP": "コマンドも巻き戻し",
            "ko-KR": "명령도 되돌리기", "hi-IN": "कमांड भी वापस",
          },
          desc: {
            "en-US": "Going back also undoes what the commands of Claude Code and other CLIs changed.",
            "es-ES": "Al volver atrás también se deshacen los comandos de Claude Code y otras CLI.",
            "fr-FR": "Le retour arrière annule aussi les commandes de Claude Code et des CLI.",
            "de-DE": "Zurückgehen macht auch Befehle von Claude Code und anderen CLIs rückgängig.",
            "it-IT": "Tornare indietro annulla anche i comandi di Claude Code e delle altre CLI.",
            "pt-BR": "Voltar também desfaz os comandos do Claude Code e de outras CLIs.",
            "id-ID": "Kembali juga membatalkan perintah Claude Code dan CLI lainnya.",
            "ja-JP": "戻ると、Claude Code など CLI のコマンドの変更も元に戻ります。",
            "ko-KR": "되돌리면 Claude Code 등 CLI 명령의 변경도 되돌아갑니다.",
            "hi-IN": "वापस जाने पर Claude Code और दूसरे CLI के कमांड भी पलट जाते हैं।",
          },
          scene: {
            kind: "terminal",
            lines: [
              { kind: "cmd", text: "mv app.ts main.ts" },
              { kind: "out", text: "rewind to this message" },
              { kind: "ok", text: "app.ts restored" },
            ],
          },
        },
        {
          title: {
            "en-US": "Always a suggestion", "es-ES": "Siempre una sugerencia", "fr-FR": "Toujours une suggestion", "de-DE": "Immer ein Vorschlag",
            "it-IT": "Sempre un suggerimento", "pt-BR": "Sempre uma sugestão", "id-ID": "Selalu ada saran", "ja-JP": "いつでも次の提案",
            "ko-KR": "언제나 다음 제안", "hi-IN": "हमेशा एक सुझाव",
          },
          desc: {
            "en-US": "Claude Code chats suggest your next message, even when the CLI offers none.",
            "es-ES": "Claude Code te sugiere el próximo mensaje aunque la CLI no dé ninguno.",
            "fr-FR": "Claude Code propose ton prochain message, même quand le CLI n'en donne pas.",
            "de-DE": "Claude Code schlägt dir die nächste Nachricht vor, auch wenn die CLI schweigt.",
            "it-IT": "Claude Code suggerisce il prossimo messaggio anche quando la CLI non lo fa.",
            "pt-BR": "O Claude Code sugere sua próxima mensagem mesmo quando a CLI não sugere.",
            "id-ID": "Claude Code menyarankan pesan berikutnya meski CLI tidak memberinya.",
            "ja-JP": "CLI が提案を出さないときも、次のメッセージを提案します。",
            "ko-KR": "CLI가 제안하지 않아도 다음 메시지를 제안합니다.",
            "hi-IN": "CLI सुझाव न दे, तब भी अगला मैसेज सुझाया जाता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "think",
                label: {
                  "en-US": "Next step…", "es-ES": "Siguiente paso…", "fr-FR": "Étape suivante…", "de-DE": "Nächster Schritt…",
                  "it-IT": "Prossimo passo…", "pt-BR": "Próximo passo…", "id-ID": "Langkah berikut…", "ja-JP": "次の一手…",
                  "ko-KR": "다음 단계…", "hi-IN": "अगला कदम…",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Suggested", "es-ES": "Sugerido", "fr-FR": "Suggéré", "de-DE": "Vorgeschlagen",
                  "it-IT": "Suggerito", "pt-BR": "Sugerido", "id-ID": "Disarankan", "ja-JP": "提案しました",
                  "ko-KR": "제안 완료", "hi-IN": "सुझाव तैयार",
                },
              },
            ],
            placeholder: {
              "en-US": "Run the tests", "es-ES": "Ejecuta los tests", "fr-FR": "Lance les tests", "de-DE": "Starte die Tests",
              "it-IT": "Esegui i test", "pt-BR": "Rode os testes", "id-ID": "Jalankan tes", "ja-JP": "テストを実行",
              "ko-KR": "테스트 실행해 줘", "hi-IN": "टेस्ट चलाओ",
            },
          },
        },
        {
          title: {
            "en-US": "Dictation in colour", "es-ES": "Dictado en color", "fr-FR": "Dictée en couleur", "de-DE": "Diktat in Farbe",
            "it-IT": "Dettatura a colori", "pt-BR": "Ditado colorido", "id-ID": "Dikte berwarna", "ja-JP": "カラフルな音声入力",
            "ko-KR": "컬러풀한 받아쓰기", "hi-IN": "रंगीन डिक्टेशन",
          },
          desc: {
            "en-US": "While you dictate, the dots in the chat box glow in a band of colours.",
            "es-ES": "Mientras dictas, los puntos del chat brillan en una franja de colores.",
            "fr-FR": "Pendant la dictée, les points de la saisie brillent en couleurs.",
            "de-DE": "Beim Diktieren leuchten die Punkte im Eingabefeld in Farben.",
            "it-IT": "Mentre detti, i punti della chat brillano in una fascia di colori.",
            "pt-BR": "Enquanto você dita, os pontos do chat brilham numa faixa de cores.",
            "id-ID": "Saat mendikte, titik di kotak chat kini menyala dalam deretan warna.",
            "ja-JP": "音声入力中、入力欄のドットが色とりどりに光ります。",
            "ko-KR": "받아쓰는 동안 입력창의 점들이 여러 색으로 빛납니다.",
            "hi-IN": "बोलते समय चैट बॉक्स के बिंदु रंगों में चमकते हैं।",
          },
          scene: {
            kind: "reply",
            quote: {
              "en-US": "Make it colourful", "es-ES": "Ponle color", "fr-FR": "Mets de la couleur", "de-DE": "Mach es bunter",
              "it-IT": "Dagli colore", "pt-BR": "Coloque cor", "id-ID": "Beri warna", "ja-JP": "色をつけて",
              "ko-KR": "색을 넣어 줘", "hi-IN": "इसमें रंग भरो",
            },
            voice: true,
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "2 improvements in this version.", "es-ES": "2 mejoras en esta versión.", "fr-FR": "2 améliorations dans cette version.",
            "de-DE": "2 Verbesserungen in dieser Version.", "it-IT": "2 miglioramenti in questa versione.", "pt-BR": "2 melhorias nesta versão.",
            "id-ID": "2 peningkatan di versi ini.", "ja-JP": "このバージョンの改善点は2つ。", "ko-KR": "이번 버전의 개선 사항 2가지.", "hi-IN": "इस संस्करण में 2 सुधार।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "improved",
                text: {
                  "en-US": "The built-in browser uses less memory.",
                  "es-ES": "El navegador integrado usa menos memoria.",
                  "fr-FR": "Le navigateur intégré consomme moins de mémoire.",
                  "de-DE": "Der eingebaute Browser braucht weniger Speicher.",
                  "it-IT": "Il browser integrato usa meno memoria.",
                  "pt-BR": "O navegador integrado usa menos memória.",
                  "id-ID": "Browser bawaan memakai lebih sedikit memori.",
                  "ja-JP": "内蔵ブラウザのメモリ使用量が減りました。",
                  "ko-KR": "내장 브라우저의 메모리 사용량이 줄었습니다.",
                  "hi-IN": "बिल्ट-इन ब्राउज़र अब कम मेमोरी लेता है।",
                },
              },
              {
                tag: "improved",
                text: {
                  "en-US": "A plugin's page only shows Update when there's a newer version.",
                  "es-ES": "Un plugin solo muestra Actualizar si hay una versión nueva.",
                  "fr-FR": "Un plugin n'affiche Mettre à jour que s'il y a du nouveau.",
                  "de-DE": "Plugins zeigen Aktualisieren nur, wenn es Neues gibt.",
                  "it-IT": "Un plugin mostra Aggiorna solo se c'è una versione nuova.",
                  "pt-BR": "Um plugin só mostra Atualizar se houver versão nova.",
                  "id-ID": "Plugin hanya menampilkan Perbarui jika ada versi baru.",
                  "ja-JP": "プラグインの「更新」は新しい版があるときだけ表示。",
                  "ko-KR": "플러그인의 업데이트 버튼은 새 버전이 있을 때만 보입니다.",
                  "hi-IN": "प्लगइन में अपडेट तभी दिखता है जब नया वर्ज़न हो।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.82",
    date: "December 7, 2026",
    added: [
      "The video editor has a library: sounds and music, 26 camera moves, 32 transitions, 30 animated titles, 24 caption styles and 12 colour looks, each tried on the card before it's added.",
      "Speed curves: a clip can speed up and slow down inside itself, drawn in the inspector.",
      "Remove silences, with a preview of the cuts, and cut a video by deleting words in its transcript.",
      "Reframe a horizontal video to 9:16, following the faces in it.",
      "Pin notes to frames of the timeline and ask Nyxs to resolve them, or ask about whatever is selected.",
      "A before/after curtain for a clip's effects, a frame counter you can type in, one picture per frame when zoomed in, and a loop of just the In/Out span.",
      "Pan a clip's sound to the left or right, and level a render to -14 LUFS when it finishes.",
      "On a Claude plan, dictation uses Claude's own dictation and knows the names of your project.",
    ],
    improved: [
      "The agent can use every control of the video editor, with the same result as clicking it.",
      "The video player keeps up better while the agent edits, and a broken scene shows as a quiet note instead of covering the player.",
      "The shortcuts panel opens with ? and sits over the whole window.",
      "A turn keeps going when the provider's connection drops midway.",
    ],
    fixed: [
      "Sessions only run on models you switched on, and a model two providers share no longer goes to the wrong one.",
      "A session that writes to another one answers in your language, not in the language of a quoted text.",
      "Connectors whose sign-in rejected the app's origin can sign in.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "A library for videos", "es-ES": "Biblioteca de vídeo", "fr-FR": "Bibliothèque vidéo", "de-DE": "Videobibliothek",
            "it-IT": "Libreria video", "pt-BR": "Biblioteca de vídeo", "id-ID": "Pustaka video", "ja-JP": "動画ライブラリ",
            "ko-KR": "동영상 라이브러리", "hi-IN": "वीडियो लाइब्रेरी",
          },
          desc: {
            "en-US": "Sounds, camera moves, transitions, titles, captions and colour looks in one click.",
            "es-ES": "Sonidos, movimientos, transiciones, títulos, subtítulos y color, a un clic.",
            "fr-FR": "Sons, mouvements, transitions, titres, sous-titres et couleurs en un clic.",
            "de-DE": "Sounds, Kamerafahrten, Übergänge, Titel, Untertitel und Farben per Klick.",
            "it-IT": "Suoni, movimenti, transizioni, titoli, sottotitoli e colore in un clic.",
            "pt-BR": "Sons, movimentos, transições, títulos, legendas e cores em um clique.",
            "id-ID": "Suara, gerakan kamera, transisi, judul, teks, dan warna dalam satu klik.",
            "ja-JP": "効果音、カメラワーク、トランジション、タイトル、字幕、色をワンクリックで。",
            "ko-KR": "효과음, 카메라 무빙, 전환, 제목, 자막, 색감을 클릭 한 번으로.",
            "hi-IN": "साउंड, कैमरा मूव, ट्रांज़िशन, टाइटल, कैप्शन और रंग, एक क्लिक में।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "think",
                label: {
                  "en-US": "Picking a style…", "es-ES": "Eligiendo estilo…", "fr-FR": "Choix du style…", "de-DE": "Stil wählen…",
                  "it-IT": "Scelgo lo stile…", "pt-BR": "Vendo estilos…", "id-ID": "Memilih gaya…", "ja-JP": "スタイルを選択中…",
                  "ko-KR": "스타일 고르는 중…", "hi-IN": "स्टाइल चुन रहा है…",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Captions added", "es-ES": "Subtítulos listos", "fr-FR": "Sous-titres prêts", "de-DE": "Untertitel fertig",
                  "it-IT": "Sottotitoli fatti", "pt-BR": "Legendas prontas", "id-ID": "Teks siap", "ja-JP": "字幕を追加しました",
                  "ko-KR": "자막 추가 완료", "hi-IN": "कैप्शन तैयार",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Stronger editing", "es-ES": "Edición más potente", "fr-FR": "Montage plus puissant", "de-DE": "Stärkerer Schnitt",
            "it-IT": "Montaggio più potente", "pt-BR": "Edição mais potente", "id-ID": "Edit lebih andal", "ja-JP": "編集がさらに強力に",
            "ko-KR": "더 강력한 편집", "hi-IN": "और दमदार एडिटिंग",
          },
          desc: {
            "en-US": "Speed curves, silence removal, a 9:16 reframe that follows faces and before/after.",
            "es-ES": "Curvas de velocidad, quitar silencios, reencuadre 9:16 que sigue caras y antes/después.",
            "fr-FR": "Courbes de vitesse, silences coupés, recadrage 9:16 qui suit les visages, avant/après.",
            "de-DE": "Tempokurven, Pausen entfernen, 9:16-Zuschnitt mit Gesichtern und Vorher/Nachher.",
            "it-IT": "Curve di velocità, via i silenzi, reframe 9:16 che segue i volti e prima/dopo.",
            "pt-BR": "Curvas de velocidade, cortar silêncios, reenquadrar 9:16 seguindo rostos, antes/depois.",
            "id-ID": "Kurva kecepatan, hapus jeda, bingkai 9:16 yang mengikuti wajah, sebelum/sesudah.",
            "ja-JP": "速度カーブ、無音カット、顔を追う9:16リフレーム、ビフォー/アフター。",
            "ko-KR": "속도 곡선, 무음 제거, 얼굴을 따라가는 9:16 리프레임, 전후 비교.",
            "hi-IN": "स्पीड कर्व, साइलेंस हटाना, चेहरे के साथ 9:16 रीफ़्रेम और पहले/बाद।",
          },
          scene: { kind: "icon", icon: "image" },
        },
        {
          title: {
            "en-US": "Notes on the timeline", "es-ES": "Notas en el vídeo", "fr-FR": "Notes sur la vidéo", "de-DE": "Notizen im Video",
            "it-IT": "Note sul video", "pt-BR": "Notas no vídeo", "id-ID": "Catatan di video", "ja-JP": "動画にメモ",
            "ko-KR": "영상에 메모", "hi-IN": "वीडियो पर नोट्स",
          },
          desc: {
            "en-US": "Pin a note to a frame and ask Nyxs to fix it: it can use every part of the editor.",
            "es-ES": "Fija una nota en un fotograma y pide a Nyxs que lo arregle: usa todo el editor.",
            "fr-FR": "Épinglez une note sur une image : Nyxs la règle et pilote tout l'éditeur.",
            "de-DE": "Hefte Notizen an Frames und lass Nyxs sie lösen: Es steuert den ganzen Editor.",
            "it-IT": "Fissa una nota su un fotogramma e chiedi a Nyxs di risolverla: usa tutto l'editor.",
            "pt-BR": "Fixe uma nota num quadro e peça ao Nyxs para resolver: ele usa todo o editor.",
            "id-ID": "Sematkan catatan di bingkai, minta Nyxs memperbaikinya: ia memakai seluruh editor.",
            "ja-JP": "フレームにメモを残すと Nyxs が直します。エディタのすべてを操作できます。",
            "ko-KR": "프레임에 메모를 남기면 Nyxs가 고칩니다. 편집기의 모든 기능을 다룹니다.",
            "hi-IN": "फ़्रेम पर नोट लगाएँ, Nyxs उसे ठीक करेगा; वह पूरा एडिटर चलाता है।",
          },
          scene: {
            kind: "reply",
            quote: {
              "en-US": "This cut feels slow", "es-ES": "Este corte va lento", "fr-FR": "Ce plan traîne", "de-DE": "Der Schnitt ist zäh",
              "it-IT": "Questo taglio è lento", "pt-BR": "Esse corte está lento", "id-ID": "Potongan ini lambat", "ja-JP": "このカットは遅い",
              "ko-KR": "이 컷이 느려요", "hi-IN": "यह कट धीमा है",
            },
          },
        },
        {
          title: {
            "en-US": "Dictate with Claude", "es-ES": "Dicta con Claude", "fr-FR": "Dictez avec Claude", "de-DE": "Mit Claude diktieren",
            "it-IT": "Detta con Claude", "pt-BR": "Dite com o Claude", "id-ID": "Dikte dengan Claude", "ja-JP": "Claude で音声入力",
            "ko-KR": "Claude로 받아쓰기", "hi-IN": "Claude से डिक्टेट करें",
          },
          desc: {
            "en-US": "On a Claude plan, dictation is Claude's own and knows your project's names.",
            "es-ES": "Con un plan de Claude, dictas con su motor y reconoce los nombres del proyecto.",
            "fr-FR": "Avec un forfait Claude, le micro utilise sa dictée et connaît les noms du projet.",
            "de-DE": "Mit Claude-Abo nutzt das Mikro Claudes Diktat und kennt die Namen im Projekt.",
            "it-IT": "Con un piano Claude, il microfono usa la sua dettatura e conosce i nomi del progetto.",
            "pt-BR": "Com um plano Claude, o microfone usa o ditado dele e conhece os nomes do projeto.",
            "id-ID": "Dengan paket Claude, mikrofon memakai dikte Claude dan mengenali nama proyek.",
            "ja-JP": "Claude のプランなら、マイクは Claude の音声入力でプロジェクト名も聞き取ります。",
            "ko-KR": "Claude 요금제에서는 마이크가 Claude 받아쓰기로 프로젝트 이름도 알아듣습니다.",
            "hi-IN": "Claude प्लान पर माइक Claude की डिक्टेशन से प्रोजेक्ट के नाम भी समझता है।",
          },
          scene: { kind: "icon", icon: "mic" },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "Steadier turns and the right models.", "es-ES": "Turnos más estables y los modelos correctos.", "fr-FR": "Des réponses plus stables, les bons modèles.",
            "de-DE": "Stabilere Antworten, die richtigen Modelle.", "it-IT": "Risposte più stabili e i modelli giusti.", "pt-BR": "Respostas mais estáveis e os modelos certos.",
            "id-ID": "Jawaban lebih stabil dan model yang tepat.", "ja-JP": "より安定した応答と、正しいモデル。", "ko-KR": "더 안정적인 응답과 올바른 모델.", "hi-IN": "ज़्यादा स्थिर जवाब और सही मॉडल।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "improved",
                text: {
                  "en-US": "A turn keeps going if the provider's connection drops.",
                  "es-ES": "Un turno sigue si se corta la conexión con el proveedor.",
                  "fr-FR": "Une réponse continue si la connexion au fournisseur coupe.",
                  "de-DE": "Antworten laufen weiter, wenn die Verbindung abbricht.",
                  "it-IT": "Una risposta continua se cade la connessione.",
                  "pt-BR": "A resposta continua se a conexão com o provedor cair.",
                  "id-ID": "Jawaban tetap berlanjut jika koneksi penyedia putus.",
                  "ja-JP": "プロバイダとの接続が切れても応答が続きます。",
                  "ko-KR": "공급자 연결이 끊겨도 응답이 이어집니다.",
                  "hi-IN": "कनेक्शन टूटे तो भी जवाब जारी रहता है।",
                },
              },
              {
                tag: "fixed",
                text: {
                  "en-US": "Sessions only use models you switched on.",
                  "es-ES": "Las sesiones solo usan modelos que activaste.",
                  "fr-FR": "Les sessions n'utilisent que vos modèles activés.",
                  "de-DE": "Sitzungen nutzen nur aktivierte Modelle.",
                  "it-IT": "Le sessioni usano solo i modelli attivati.",
                  "pt-BR": "As sessões só usam modelos que você ativou.",
                  "id-ID": "Sesi hanya memakai model yang Anda aktifkan.",
                  "ja-JP": "セッションは有効にしたモデルだけを使います。",
                  "ko-KR": "세션은 켜 둔 모델만 사용합니다.",
                  "hi-IN": "सेशन सिर्फ़ चालू किए मॉडल इस्तेमाल करते हैं।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.81",
    date: "December 6, 2026",
    added: [
      "Talk to Claude by voice on a Claude plan: the wave button beside the microphone starts a call in the session, Claude answers aloud in its own voice as it writes, and talking over it stops it.",
      "A vidIQ connector, to research YouTube channels, videos and keywords.",
    ],
    improved: [
      "The account menu is laid out like Claude's: Settings, Language, Help (shortcuts, what's new, links and legal) and Give feedback, with Claude's icons.",
      "Changing the effort of a Claude Code session applies at once, without restarting its process.",
    ],
    fixed: [
      "Connectors with a long sign-in token keep it on Windows, and Connect signs in again when a connector's token is missing.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Talk to Claude", "es-ES": "Habla con Claude", "fr-FR": "Parlez à Claude", "de-DE": "Mit Claude sprechen",
            "it-IT": "Parla con Claude", "pt-BR": "Fale com o Claude", "id-ID": "Bicara dengan Claude", "ja-JP": "Claude と話す",
            "ko-KR": "Claude와 대화", "hi-IN": "Claude से बात करें",
          },
          desc: {
            "en-US": "On a Claude plan, call Claude from the chat box: it answers aloud as it works.",
            "es-ES": "Con tu plan de Claude, llámalo desde el chat: te responde en voz alta.",
            "fr-FR": "Avec un forfait Claude, appelez-le depuis le chat : il répond à voix haute.",
            "de-DE": "Mit Claude-Abo rufst du Claude im Chat an. Er antwortet dir laut.",
            "it-IT": "Con un piano Claude, chiamalo dalla chat: ti risponde a voce.",
            "pt-BR": "Com um plano Claude, ligue pelo chat: ele responde em voz alta.",
            "id-ID": "Dengan paket Claude, telepon Claude dari chat: ia menjawab dengan suara.",
            "ja-JP": "Claude のプランなら、チャットから通話。声で答えます。",
            "ko-KR": "Claude 요금제로 채팅에서 통화하세요. 음성으로 답합니다.",
            "hi-IN": "Claude प्लान के साथ चैट से कॉल करें, वह बोलकर जवाब देता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "think",
                label: {
                  "en-US": "Listening…", "es-ES": "Escuchando…", "fr-FR": "J'écoute…", "de-DE": "Hört zu…", "it-IT": "In ascolto…",
                  "pt-BR": "Ouvindo…", "id-ID": "Mendengarkan…", "ja-JP": "聞いています…", "ko-KR": "듣는 중…", "hi-IN": "सुन रहा है…",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Speaking…", "es-ES": "Hablando…", "fr-FR": "Je parle…", "de-DE": "Spricht…", "it-IT": "Sto parlando…",
                  "pt-BR": "Falando…", "id-ID": "Berbicara…", "ja-JP": "話しています…", "ko-KR": "말하는 중…", "hi-IN": "बोल रहा है…",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "A clearer account menu", "es-ES": "Menú de cuenta renovado", "fr-FR": "Menu du compte revu", "de-DE": "Neues Kontomenü",
            "it-IT": "Menu account rinnovato", "pt-BR": "Menu da conta renovado", "id-ID": "Menu akun baru", "ja-JP": "アカウントメニューを刷新",
            "ko-KR": "새 계정 메뉴", "hi-IN": "नया अकाउंट मेनू",
          },
          desc: {
            "en-US": "Help gathers shortcuts, what's new, links and legal; feedback is one click away.",
            "es-ES": "Ayuda reúne atajos, novedades, enlaces y legal; comentarios en un clic.",
            "fr-FR": "Aide regroupe raccourcis, nouveautés, liens et mentions ; avis en un clic.",
            "de-DE": "Hilfe bündelt Kürzel, Neues, Links und Rechtliches; Feedback per Klick.",
            "it-IT": "Aiuto riunisce scorciatoie, novità, link e note legali; feedback in un clic.",
            "pt-BR": "Ajuda reúne atalhos, novidades, links e termos; feedback em um clique.",
            "id-ID": "Bantuan memuat pintasan, info baru, tautan, dan legal; masukan sekali klik.",
            "ja-JP": "ヘルプにショートカット、新機能、リンク、法的情報をまとめました。",
            "ko-KR": "도움말에 단축키, 새 소식, 링크, 법적 고지를 모았습니다.",
            "hi-IN": "सहायता में शॉर्टकट, नया क्या है, लिंक और कानूनी जानकारी एक जगह।",
          },
          scene: { kind: "icon", icon: "layers" },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "A new connector and a faster Claude Code.", "es-ES": "Un conector nuevo y un Claude Code más ágil.", "fr-FR": "Un nouveau connecteur et un Claude Code plus vif.",
            "de-DE": "Ein neuer Connector und schnelleres Claude Code.", "it-IT": "Un nuovo connettore e un Claude Code più rapido.", "pt-BR": "Um conector novo e um Claude Code mais ágil.",
            "id-ID": "Konektor baru dan Claude Code lebih gesit.", "ja-JP": "新しいコネクタと、より速い Claude Code。", "ko-KR": "새 커넥터와 더 빨라진 Claude Code.", "hi-IN": "नया कनेक्टर और तेज़ Claude Code।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "new",
                text: {
                  "en-US": "vidIQ connector: research YouTube channels and keywords.",
                  "es-ES": "Conector vidIQ: investiga canales y palabras clave de YouTube.",
                  "fr-FR": "Connecteur vidIQ : chaînes et mots-clés YouTube.",
                  "de-DE": "vidIQ-Connector: YouTube-Kanäle und Keywords recherchieren.",
                  "it-IT": "Connettore vidIQ: canali e parole chiave di YouTube.",
                  "pt-BR": "Conector vidIQ: pesquise canais e palavras-chave do YouTube.",
                  "id-ID": "Konektor vidIQ: riset kanal dan kata kunci YouTube.",
                  "ja-JP": "vidIQ コネクタ：YouTube のチャンネルやキーワードを調査。",
                  "ko-KR": "vidIQ 커넥터: YouTube 채널과 키워드 조사.",
                  "hi-IN": "vidIQ कनेक्टर: YouTube चैनल और कीवर्ड खोजें।",
                },
              },
              {
                tag: "improved",
                text: {
                  "en-US": "Claude Code switches effort at once, without restarting.",
                  "es-ES": "Claude Code cambia el esfuerzo al instante, sin reiniciarse.",
                  "fr-FR": "Claude Code change d'effort aussitôt, sans redémarrer.",
                  "de-DE": "Claude Code wechselt den Aufwand sofort, ohne Neustart.",
                  "it-IT": "Claude Code cambia l'impegno subito, senza riavviarsi.",
                  "pt-BR": "O Claude Code muda o esforço na hora, sem reiniciar.",
                  "id-ID": "Claude Code mengganti upaya seketika, tanpa memulai ulang.",
                  "ja-JP": "Claude Code の努力レベルを再起動なしで即切り替え。",
                  "ko-KR": "Claude Code가 재시작 없이 바로 노력 수준을 바꿉니다.",
                  "hi-IN": "Claude Code बिना रीस्टार्ट के तुरंत प्रयास बदलता है।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.80",
    date: "December 6, 2026",
    added: [
      "Crop images and videos on a design's canvas: double-click or Crop, drag to frame, zoom with the wheel; videos play on a loop, with Play/Pause and a cover image from the toolbar.",
      "Export a design's artboards from the artifact's menu as PNG, PDF or the whole project (.zip), choosing which artboards go in.",
      "Edit the points of a drawing inside an artboard, link to another artifact with a card on the canvas, and choose whether artboards pasted from another design keep their code.",
      "The agent can profile a page in the built-in browser to see which code takes the time, and read or run code inside a page embedded from another site (Windows).",
      "Gmail connects through your own Google client, made in one step with Google's personal setup; Google Calendar keeps working as before.",
    ],
    improved: [
      "The design inspector adds transforms, filters, text shadows, contrast measured against the real background, grid cells and spans, lists, dividers, form controls, per-side spacing and borders, and editing several artboards at once.",
      "Copy as PNG is instant and exact, with fonts, images and icons, and PDF exports keep their links clickable and their text searchable.",
      "In a design, Ctrl+V pastes what you copied there and Ctrl+Shift+V pastes from the system clipboard, images included; dragging a number field is a single undo step.",
      "In 3D shorts characters sit on chairs, and scenes play in the editor without a pause at each cut.",
      "A message shows one card per artifact, and a menu item you can't use says why.",
    ],
    fixed: [
      "A file dropped on a design no longer gets attached to the chat too.",
      "Deleting a video or a link card on a design now says what was deleted.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Design editor, polished", "es-ES": "Editor de diseño mejorado", "fr-FR": "Éditeur de design affiné", "de-DE": "Besserer Design-Editor",
            "it-IT": "Editor di design rifinito", "pt-BR": "Editor de design refinado", "id-ID": "Editor desain lebih rapi", "ja-JP": "デザインエディターを強化",
            "ko-KR": "더 다듬어진 디자인 편집기", "hi-IN": "बेहतर डिज़ाइन एडिटर",
          },
          desc: {
            "en-US": "Crop photos and videos, add effects, check contrast, export to PDF with links.",
            "es-ES": "Recorta fotos y vídeos, añade efectos, mide el contraste y exporta a PDF.",
            "fr-FR": "Recadre photos et vidéos, ajoute des effets, vérifie le contraste, exporte en PDF.",
            "de-DE": "Fotos und Videos zuschneiden, Effekte, Kontrast prüfen, als PDF exportieren.",
            "it-IT": "Ritaglia foto e video, aggiungi effetti, controlla il contrasto, esporta in PDF.",
            "pt-BR": "Corte fotos e vídeos, adicione efeitos, veja o contraste e exporte em PDF.",
            "id-ID": "Pangkas foto dan video, beri efek, cek kontras, lalu ekspor ke PDF.",
            "ja-JP": "写真や動画の切り抜き、エフェクト、コントラスト確認、PDF書き出し。",
            "ko-KR": "사진·동영상 자르기, 효과, 대비 확인, PDF 내보내기까지.",
            "hi-IN": "फ़ोटो-वीडियो क्रॉप करें, इफ़ेक्ट जोड़ें, कंट्रास्ट जाँचें, PDF बनाएँ।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "code",
                label: {
                  "en-US": "Cropping the photo", "es-ES": "Recorto la foto", "fr-FR": "Recadre la photo", "de-DE": "Schneidet Foto zu", "it-IT": "Ritaglio la foto",
                  "pt-BR": "Cortando a foto", "id-ID": "Memangkas foto", "ja-JP": "写真を切り抜き中", "ko-KR": "사진 자르는 중", "hi-IN": "फ़ोटो क्रॉप कर रहा",
                },
              },
              {
                pose: "think",
                label: {
                  "en-US": "Checking contrast", "es-ES": "Mido el contraste", "fr-FR": "Vérifie le contraste", "de-DE": "Prüft Kontrast", "it-IT": "Controllo il contrasto",
                  "pt-BR": "Vendo o contraste", "id-ID": "Mengecek kontras", "ja-JP": "コントラスト確認中", "ko-KR": "대비 확인 중", "hi-IN": "कंट्रास्ट जाँच रहा",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Exported as PDF", "es-ES": "Exportado a PDF", "fr-FR": "Exporté en PDF", "de-DE": "Als PDF exportiert", "it-IT": "Esportato in PDF",
                  "pt-BR": "Exportado em PDF", "id-ID": "Diekspor ke PDF", "ja-JP": "PDFに書き出し完了", "ko-KR": "PDF로 내보냄", "hi-IN": "PDF में निर्यात",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Find what slows a page", "es-ES": "Qué hace lenta una web", "fr-FR": "Ce qui ralentit une page", "de-DE": "Was Seiten bremst",
            "it-IT": "Cosa rallenta una pagina", "pt-BR": "O que trava a página", "id-ID": "Apa yang bikin lambat", "ja-JP": "ページが遅い原因を特定",
            "ko-KR": "페이지가 느린 이유 찾기", "hi-IN": "पेज धीमा क्यों है",
          },
          desc: {
            "en-US": "The agent profiles a page in the built-in browser and sees which code takes the time.",
            "es-ES": "El agente perfila una página en el navegador integrado y ve qué código tarda.",
            "fr-FR": "L'agent profile une page dans le navigateur intégré et voit quel code est lent.",
            "de-DE": "Der Agent misst eine Seite im Browser und sieht, welcher Code Zeit kostet.",
            "it-IT": "L'agente profila una pagina nel browser integrato e vede quale codice è lento.",
            "pt-BR": "O agente perfila uma página no navegador integrado e vê qual código demora.",
            "id-ID": "Agen memprofil halaman di peramban bawaan dan melihat kode yang lambat.",
            "ja-JP": "内蔵ブラウザーでページを計測し、時間のかかるコードを特定します。",
            "ko-KR": "내장 브라우저에서 페이지를 측정해 오래 걸리는 코드를 찾아요.",
            "hi-IN": "एजेंट बिल्ट-इन ब्राउज़र में पेज मापकर धीमा कोड ढूँढता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "search",
                label: {
                  "en-US": "Profiling for 5 s", "es-ES": "Perfilo 5 s", "fr-FR": "Profile 5 s", "de-DE": "Misst 5 s", "it-IT": "Profilo 5 s",
                  "pt-BR": "Perfilando 5 s", "id-ID": "Memprofil 5 dtk", "ja-JP": "5秒間計測中", "ko-KR": "5초 측정 중", "hi-IN": "5 सेकंड माप रहा",
                },
              },
              {
                pose: "think",
                label: {
                  "en-US": "render(): 80%", "es-ES": "render(): 80 %", "fr-FR": "render() : 80 %", "de-DE": "render(): 80 %", "it-IT": "render(): 80%",
                  "pt-BR": "render(): 80%", "id-ID": "render(): 80%", "ja-JP": "render()が80%", "ko-KR": "render()가 80%", "hi-IN": "render() में 80%",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Fixed, 3× faster", "es-ES": "3× más rápido", "fr-FR": "Corrigé, 3× plus vite", "de-DE": "3× schneller", "it-IT": "3× più veloce",
                  "pt-BR": "3× mais rápido", "id-ID": "3× lebih cepat", "ja-JP": "修正、3倍速く", "ko-KR": "수정, 3배 빨라짐", "hi-IN": "ठीक, 3× तेज़",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Smoother 3D shorts", "es-ES": "Shorts 3D más fluidos", "fr-FR": "Shorts 3D plus fluides", "de-DE": "Flüssigere 3D-Shorts",
            "it-IT": "Short 3D più fluidi", "pt-BR": "Shorts 3D mais fluidos", "id-ID": "Shorts 3D lebih mulus", "ja-JP": "3Dショートがなめらかに",
            "ko-KR": "더 부드러운 3D 쇼츠", "hi-IN": "स्मूद 3D शॉर्ट्स",
          },
          desc: {
            "en-US": "Characters sit on chairs, and 3D scenes play in the editor without a pause at each cut.",
            "es-ES": "Los personajes se sientan en sillas y las escenas 3D ya no se paran en cada corte.",
            "fr-FR": "Les personnages s'assoient, et les scènes 3D ne s'arrêtent plus à chaque coupe.",
            "de-DE": "Figuren sitzen auf Stühlen, 3D-Szenen laufen ohne Hänger bei jedem Schnitt.",
            "it-IT": "I personaggi si siedono e le scene 3D non si fermano più a ogni stacco.",
            "pt-BR": "Os personagens sentam em cadeiras e as cenas 3D não travam mais a cada corte.",
            "id-ID": "Karakter bisa duduk, dan adegan 3D tak lagi tersendat di tiap potongan.",
            "ja-JP": "キャラクターが椅子に座り、3Dシーンはカットごとに止まりません。",
            "ko-KR": "캐릭터가 의자에 앉고, 3D 장면이 컷마다 멈추지 않아요.",
            "hi-IN": "किरदार कुर्सी पर बैठते हैं, 3D सीन हर कट पर नहीं रुकते।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "code",
                label: {
                  "en-US": "Placing the couple", "es-ES": "Coloco a la pareja", "fr-FR": "Place le couple", "de-DE": "Stellt das Paar auf", "it-IT": "Sistemo la coppia",
                  "pt-BR": "Colocando o casal", "id-ID": "Menata pasangan", "ja-JP": "2人を配置中", "ko-KR": "두 사람 배치 중", "hi-IN": "जोड़ी को रख रहा",
                },
              },
              {
                pose: "think",
                label: {
                  "en-US": "Scene 2 of 4", "es-ES": "Escena 2 de 4", "fr-FR": "Scène 2 sur 4", "de-DE": "Szene 2 von 4", "it-IT": "Scena 2 di 4",
                  "pt-BR": "Cena 2 de 4", "id-ID": "Adegan 2 dari 4", "ja-JP": "シーン2/4", "ko-KR": "장면 2/4", "hi-IN": "सीन 2 / 4",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Short ready", "es-ES": "Short listo", "fr-FR": "Short prêt", "de-DE": "Short fertig", "it-IT": "Short pronto",
                  "pt-BR": "Short pronto", "id-ID": "Short siap", "ja-JP": "ショート完成", "ko-KR": "쇼츠 완성", "hi-IN": "शॉर्ट तैयार",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "An improvement and a fix in this version.", "es-ES": "Una mejora y un arreglo en esta versión.", "fr-FR": "Une amélioration et une correction.",
            "de-DE": "Eine Verbesserung und eine Korrektur.", "it-IT": "Un miglioramento e una correzione.", "pt-BR": "Uma melhoria e uma correção nesta versão.",
            "id-ID": "Satu peningkatan dan satu perbaikan.", "ja-JP": "このバージョンの改善と修正。", "ko-KR": "이번 버전의 개선과 수정.", "hi-IN": "इस संस्करण में एक बेहतरी और एक सुधार।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "improved",
                text: {
                  "en-US": "Gmail connects through your own Google client.",
                  "es-ES": "Gmail se conecta con tu propio cliente de Google.",
                  "fr-FR": "Gmail se connecte via ton propre client Google.",
                  "de-DE": "Gmail nutzt deinen eigenen Google-Client.",
                  "it-IT": "Gmail si collega con il tuo client Google.",
                  "pt-BR": "O Gmail conecta pelo seu próprio cliente Google.",
                  "id-ID": "Gmail terhubung lewat klien Google milik Anda.",
                  "ja-JP": "Gmailは自分のGoogleクライアントで接続。",
                  "ko-KR": "Gmail은 내 Google 클라이언트로 연결돼요.",
                  "hi-IN": "Gmail आपके अपने Google क्लाइंट से जुड़ता है।",
                },
              },
              {
                tag: "fixed",
                text: {
                  "en-US": "A file dropped on a design no longer lands in the chat.",
                  "es-ES": "Un archivo soltado en un diseño ya no va al chat.",
                  "fr-FR": "Un fichier déposé sur un design ne va plus au chat.",
                  "de-DE": "Dateien auf einem Design landen nicht mehr im Chat.",
                  "it-IT": "Un file trascinato su un design non va più in chat.",
                  "pt-BR": "Um arquivo solto num design não vai mais para o chat.",
                  "id-ID": "Berkas yang dijatuhkan ke desain tak masuk obrolan.",
                  "ja-JP": "デザインに置いたファイルがチャットに入らなくなりました。",
                  "ko-KR": "디자인에 놓은 파일이 더는 채팅에 붙지 않아요.",
                  "hi-IN": "डिज़ाइन पर छोड़ी फ़ाइल अब चैट में नहीं जाती।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.79",
    date: "December 5, 2026",
    added: [
      "Artifacts, like Claude's: a page with everything the agent made (documents, slides, spreadsheets, designs, data and whiteboards), with search, filters, folders and pins in the sidebar, each opening beside the chat with its versions.",
      "A design editor for design artifacts: artboards on a canvas with pages, text, notes, pencil, shapes and comments, an inspector with properties, layers, code, tweaks and theme, prototype playback, and exports to PNG, PDF, HTML and SVG.",
      "Comment on a design and mention @Nyxs: the agent makes the change, replies in the thread and resolves it.",
      "The + button in the message box opens a menu like Claude's: add files or photos (Ctrl+U), add a folder, record a skill, open the slash commands, and turn Nyxs' tools and your plugins on or off.",
      "Give a session a folder besides its project's: the agent can read and change it, Claude Code included.",
      "The agent can propose a goal for a long task, and you approve it in the chat.",
      "Code search finds exact names: a keyword index built on your PC joins the semantic one, and the agent can search past sessions, memories and commits. Claude Code and the other command-line agents get it too.",
    ],
    improved: [
      "Goal mode works like Claude Code's: it waits for sub-agents and background commands instead of pushing the agent on, checks in when the wait grows long, ends a goal that can't be met, sends the agent on after a turn cut short, and notifies you once at the end.",
      "Each goal check is one line in the chat with its time, turns and tokens, and the goal card says whether the goal is active, paused, achieved or couldn't be achieved.",
      "Record a skill asks first: it says what gets recorded and lets you pick the microphone or turn it off.",
      "While the agent uses the computer, the small window shows the session that is using it.",
      "The machine chip in the message box reads This computer instead of Local.",
    ],
    fixed: [
      "A Claude Code session no longer gets stuck repeating \"No message found\" after an automatic compaction: it goes on in a new session with the chat's history.",
      "A project card's menu now opens over the cards after it.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Artifacts, like Claude's", "es-ES": "Artefactos, como en Claude", "fr-FR": "Artefacts, comme Claude", "de-DE": "Artefakte wie bei Claude",
            "it-IT": "Artefatti come in Claude", "pt-BR": "Artefatos como no Claude", "id-ID": "Artefak seperti Claude", "ja-JP": "アーティファクト登場",
            "ko-KR": "Claude 같은 아티팩트", "hi-IN": "Claude जैसे आर्टिफ़ैक्ट",
          },
          desc: {
            "en-US": "Documents, slides and designs open beside the chat, with versions and a design editor.",
            "es-ES": "Documentos, diapositivas y diseños junto al chat, con versiones y un editor de diseño.",
            "fr-FR": "Documents, diapos et maquettes près du chat, avec versions et éditeur de design.",
            "de-DE": "Dokumente, Folien und Designs neben dem Chat, mit Versionen und Design-Editor.",
            "it-IT": "Documenti, slide e design accanto alla chat, con versioni e un editor di design.",
            "pt-BR": "Documentos, slides e designs ao lado do chat, com versões e um editor de design.",
            "id-ID": "Dokumen, slide, dan desain di samping obrolan, dengan versi dan editor desain.",
            "ja-JP": "ドキュメントやスライド、デザインがチャットの横に。履歴とデザインエディター付き。",
            "ko-KR": "문서, 슬라이드, 디자인이 채팅 옆에 열려요. 버전 기록과 디자인 편집기까지.",
            "hi-IN": "दस्तावेज़, स्लाइड और डिज़ाइन चैट के पास, वर्ज़न और डिज़ाइन एडिटर के साथ।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "think",
                label: {
                  "en-US": "Planning 3 screens", "es-ES": "Planeo 3 pantallas", "fr-FR": "Prépare 3 écrans", "de-DE": "Plant 3 Screens", "it-IT": "Pianifico 3 schermi",
                  "pt-BR": "Planejando 3 telas", "id-ID": "Merancang 3 layar", "ja-JP": "3画面を計画中", "ko-KR": "화면 3개 구상 중", "hi-IN": "3 स्क्रीन की योजना",
                },
              },
              {
                pose: "code",
                label: {
                  "en-US": "Drawing screens", "es-ES": "Dibujo las pantallas", "fr-FR": "Dessine les écrans", "de-DE": "Zeichnet Artboards", "it-IT": "Disegno le tavole",
                  "pt-BR": "Desenhando as telas", "id-ID": "Menggambar layar", "ja-JP": "画面を作成中", "ko-KR": "아트보드 그리는 중", "hi-IN": "स्क्रीन बना रहा है",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Design ready", "es-ES": "Diseño listo", "fr-FR": "Maquette prête", "de-DE": "Design fertig", "it-IT": "Design pronto",
                  "pt-BR": "Design pronto", "id-ID": "Desain siap", "ja-JP": "デザイン完成", "ko-KR": "디자인 완성", "hi-IN": "डिज़ाइन तैयार",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "A + menu like Claude's", "es-ES": "Menú + como en Claude", "fr-FR": "Un menu + comme Claude", "de-DE": "Ein +-Menü wie bei Claude",
            "it-IT": "Menu + come in Claude", "pt-BR": "Menu + como no Claude", "id-ID": "Menu + seperti Claude", "ja-JP": "Claudeと同じ＋メニュー",
            "ko-KR": "Claude 같은 + 메뉴", "hi-IN": "Claude जैसा + मेन्यू",
          },
          desc: {
            "en-US": "Add files or a folder, record a skill, open slash commands, turn plugins on or off.",
            "es-ES": "Añade archivos o una carpeta, graba una skill, abre los comandos y activa plugins.",
            "fr-FR": "Fichiers ou dossier, enregistrer une skill, commandes slash, plugins à activer.",
            "de-DE": "Dateien oder Ordner hinzufügen, Skill aufnehmen, Befehle öffnen, Plugins schalten.",
            "it-IT": "Aggiungi file o una cartella, registra una skill, apri i comandi, gestisci i plugin.",
            "pt-BR": "Adicione arquivos ou uma pasta, grave uma skill, abra comandos e ligue plugins.",
            "id-ID": "Tambah berkas atau folder, rekam skill, buka perintah, dan atur plugin.",
            "ja-JP": "ファイルやフォルダーの追加、Skillの録画、コマンド、プラグインの切り替え。",
            "ko-KR": "파일·폴더 추가, Skill 녹화, 슬래시 명령어, 플러그인 켜고 끄기.",
            "hi-IN": "फ़ाइल या फ़ोल्डर जोड़ें, Skill रिकॉर्ड करें, कमांड खोलें, प्लगइन चालू करें।",
          },
          scene: {
            kind: "reply",
            quote: {
              "en-US": "Use the brand guide too", "es-ES": "Usa también la guía de marca", "fr-FR": "Utilise aussi la charte", "de-DE": "Nimm auch den Styleguide",
              "it-IT": "Usa anche la guida di stile", "pt-BR": "Use também o guia da marca", "id-ID": "Pakai juga panduan merek", "ja-JP": "ブランドガイドも使って",
              "ko-KR": "브랜드 가이드도 참고해", "hi-IN": "ब्रांड गाइड भी देखो",
            },
            attach: [{ icon: "folder", label: "brand/" }, { icon: "image", label: "logo.png" }],
          },
        },
        {
          title: {
            "en-US": "Smarter goals", "es-ES": "Objetivos más listos", "fr-FR": "Des objectifs plus malins", "de-DE": "Klügere Ziele",
            "it-IT": "Obiettivi più furbi", "pt-BR": "Objetivos mais espertos", "id-ID": "Tujuan lebih cerdas", "ja-JP": "賢くなった目標",
            "ko-KR": "더 똑똑해진 목표", "hi-IN": "स्मार्ट लक्ष्य",
          },
          desc: {
            "en-US": "Goals wait for sub-agents, end when impossible, and notify you once, as in Claude Code.",
            "es-ES": "Esperan a los subagentes, terminan si son imposibles y avisan una sola vez.",
            "fr-FR": "Ils attendent les sous-agents, s'arrêtent si impossibles et préviennent une fois.",
            "de-DE": "Ziele warten auf Subagenten, enden, wenn unmöglich, und melden sich einmal.",
            "it-IT": "Aspettano i sottoagenti, si fermano se impossibili e avvisano una volta sola.",
            "pt-BR": "Esperam os subagentes, param se forem impossíveis e avisam uma vez só.",
            "id-ID": "Menunggu sub-agen, berhenti jika mustahil, dan memberi tahu sekali saja.",
            "ja-JP": "サブエージェントを待ち、不可能なら終了し、通知は1回だけ。",
            "ko-KR": "하위 에이전트를 기다리고, 불가능하면 끝내고, 알림은 한 번만.",
            "hi-IN": "सब-एजेंट का इंतज़ार, असंभव हो तो रुकना, और सिर्फ़ एक सूचना।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "code",
                label: {
                  "en-US": "Working on the goal", "es-ES": "Voy a por el objetivo", "fr-FR": "Avance sur l'objectif", "de-DE": "Arbeitet am Ziel", "it-IT": "Lavoro all'obiettivo",
                  "pt-BR": "Rumo ao objetivo", "id-ID": "Mengerjakan tujuan", "ja-JP": "目標に取り組み中", "ko-KR": "목표 작업 중", "hi-IN": "लक्ष्य पर काम",
                },
              },
              {
                pose: "think",
                label: {
                  "en-US": "Waiting for 3 agents", "es-ES": "Espero a 3 agentes", "fr-FR": "Attend 3 agents", "de-DE": "3 Agenten laufen", "it-IT": "Aspetto 3 agenti",
                  "pt-BR": "Espera 3 agentes", "id-ID": "Menunggu 3 agen", "ja-JP": "3エージェント待ち", "ko-KR": "에이전트 3개 대기", "hi-IN": "3 एजेंट का इंतज़ार",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Goal achieved", "es-ES": "Objetivo conseguido", "fr-FR": "Objectif atteint", "de-DE": "Ziel erreicht", "it-IT": "Obiettivo raggiunto",
                  "pt-BR": "Objetivo alcançado", "id-ID": "Tujuan tercapai", "ja-JP": "目標を達成", "ko-KR": "목표 달성", "hi-IN": "लक्ष्य पूरा",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Search finds exact names", "es-ES": "Busca nombres exactos", "fr-FR": "Recherche par nom exact", "de-DE": "Suche nach exakten Namen",
            "it-IT": "Ricerca per nome esatto", "pt-BR": "Busca por nome exato", "id-ID": "Cari nama yang persis", "ja-JP": "名前で正確に検索",
            "ko-KR": "정확한 이름으로 검색", "hi-IN": "सटीक नाम से खोज",
          },
          desc: {
            "en-US": "A keyword index on your PC joins the semantic one, and past sessions are searchable.",
            "es-ES": "Un índice de palabras en tu PC se suma al semántico, y busca en sesiones pasadas.",
            "fr-FR": "Un index de mots sur ton PC s'ajoute au sémantique, sessions passées comprises.",
            "de-DE": "Ein Wortindex auf deinem PC ergänzt den semantischen, auch für alte Sitzungen.",
            "it-IT": "Un indice di parole sul tuo PC si somma al semantico, anche per le sessioni passate.",
            "pt-BR": "Um índice de palavras no seu PC soma-se ao semântico, inclusive sessões antigas.",
            "id-ID": "Indeks kata di PC Anda melengkapi yang semantik, termasuk sesi sebelumnya.",
            "ja-JP": "PC上のキーワード索引が意味検索を補い、過去のセッションも検索できます。",
            "ko-KR": "PC의 키워드 색인이 의미 검색을 보완하고, 지난 세션도 검색돼요.",
            "hi-IN": "आपके PC पर शब्द इंडेक्स सिमेंटिक खोज के साथ, पुराने सत्र भी खोजें।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "search",
                label: {
                  "en-US": "Searching the code", "es-ES": "Busco en el código", "fr-FR": "Fouille le code", "de-DE": "Sucht im Code", "it-IT": "Cerco nel codice",
                  "pt-BR": "Buscando no código", "id-ID": "Mencari di kode", "ja-JP": "コードを検索中", "ko-KR": "코드 검색 중", "hi-IN": "कोड में खोज",
                },
              },
              {
                pose: "search",
                label: {
                  "en-US": "Checking history", "es-ES": "Reviso historial", "fr-FR": "Lit les sessions", "de-DE": "Liest alte Sitzungen", "it-IT": "Leggo lo storico",
                  "pt-BR": "Lê o histórico", "id-ID": "Membaca sesi lama", "ja-JP": "履歴を確認中", "ko-KR": "지난 세션 읽는 중", "hi-IN": "पुराने सत्र पढ़ रहा",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Found it", "es-ES": "Encontrado", "fr-FR": "Trouvé", "de-DE": "Gefunden", "it-IT": "Trovato",
                  "pt-BR": "Achei", "id-ID": "Ketemu", "ja-JP": "見つけた", "ko-KR": "찾았어요", "hi-IN": "मिल गया",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "A fix and an improvement in this version.", "es-ES": "Un arreglo y una mejora en esta versión.", "fr-FR": "Une correction et une amélioration.",
            "de-DE": "Eine Korrektur und eine Verbesserung.", "it-IT": "Una correzione e un miglioramento.", "pt-BR": "Uma correção e uma melhoria nesta versão.",
            "id-ID": "Satu perbaikan dan satu peningkatan.", "ja-JP": "このバージョンの修正と改善。", "ko-KR": "이번 버전의 수정과 개선.", "hi-IN": "इस संस्करण में एक सुधार और एक बेहतरी।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "fixed",
                text: {
                  "en-US": "Claude Code no longer gets stuck after a compaction.",
                  "es-ES": "Claude Code ya no se atasca después de compactar.",
                  "fr-FR": "Claude Code ne bloque plus après une compaction.",
                  "de-DE": "Claude Code hängt nach dem Kompaktieren nicht mehr.",
                  "it-IT": "Claude Code non si blocca più dopo la compattazione.",
                  "pt-BR": "O Claude Code não trava mais depois de compactar.",
                  "id-ID": "Claude Code tak lagi macet setelah pemadatan.",
                  "ja-JP": "圧縮後にClaude Codeが止まらなくなりました。",
                  "ko-KR": "압축 후 Claude Code가 더는 멈추지 않아요.",
                  "hi-IN": "कॉम्पैक्शन के बाद Claude Code अब नहीं अटकता।",
                },
              },
              {
                tag: "improved",
                text: {
                  "en-US": "Record a skill asks first and lets you pick the microphone.",
                  "es-ES": "Grabar una Skill pregunta antes y deja elegir el micrófono.",
                  "fr-FR": "Enregistrer une Skill demande d'abord, micro au choix.",
                  "de-DE": "Skill aufnehmen fragt zuerst, Mikrofon wählbar.",
                  "it-IT": "Registra una Skill chiede prima e fa scegliere il microfono.",
                  "pt-BR": "Gravar uma Skill pergunta antes e deixa escolher o microfone.",
                  "id-ID": "Rekam Skill bertanya dulu, mikrofon bisa dipilih.",
                  "ja-JP": "Skillの録画は開始前に確認し、マイクを選べます。",
                  "ko-KR": "Skill 녹화 전에 묻고 마이크를 고를 수 있어요.",
                  "hi-IN": "Skill रिकॉर्ड करने से पहले पूछता है, माइक चुनें।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.78",
    date: "December 5, 2026",
    added: [
      "Projects are rebuilt like Claude's: a page of project cards with Pinned and Recents, search and sort, and each project's ⋯ menu on its card, in its header and in the sidebar.",
      "Give each project an icon and a color from Claude's 105 icons, picked for you from the name as you type it.",
      "Connect GitHub when you create a project and pick one of your repositories from a search.",
      "A project's panel runs the full height with Threads and Context, search, filters, a width you can drag, and a menu on each thread to rename, pin, set reminders or resolve it.",
      "Threads open inside the project's panel, next to the coordinator.",
      "Project settings come in sections: the coordinator's and the threads' models, pause, restart, continuing after usage limits, and each thread's token usage.",
      "Project memory works like Claude's: a MEMORY.md of up to 16 KB that every thread reads, memory files read when needed, and notes any thread can save.",
      "Notifications per project, and the coordinator welcomes you when you create one.",
    ],
    improved: [
      "In 3D shorts the agent directs each scene by who stands at which mark and how it is framed, and Nyxs works out the camera and positions, catching anyone cut off, hidden or inside the furniture before a frame is drawn.",
      "Chapter titles in the chat are centered between two wavy lines.",
    ],
    fixed: [
      "Each session keeps its own effort level: changing it in one no longer changes the others.",
      "A turn's final message is no longer lost after its summary card.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Projects, rebuilt", "es-ES": "Proyectos renovados", "fr-FR": "Projets repensés", "de-DE": "Projekte neu gedacht",
            "it-IT": "Progetti rinnovati", "pt-BR": "Projetos renovados", "id-ID": "Proyek yang baru", "ja-JP": "新しいプロジェクト",
            "ko-KR": "새로워진 프로젝트", "hi-IN": "नए प्रोजेक्ट",
          },
          desc: {
            "en-US": "Pinned and Recents, and a panel where threads open beside the coordinator.",
            "es-ES": "Fijados y Recientes, y un panel donde los hilos se abren junto al coordinador.",
            "fr-FR": "Épinglés et Récents, et un panneau où les fils s'ouvrent près du coordinateur.",
            "de-DE": "Angeheftete und letzte Projekte, Threads direkt neben dem Koordinator.",
            "it-IT": "Fissati e Recenti, e un pannello dove i thread si aprono accanto al coordinatore.",
            "pt-BR": "Fixados e Recentes, e um painel onde as threads abrem ao lado do coordenador.",
            "id-ID": "Disematkan dan Terbaru, dan utas terbuka di samping koordinator.",
            "ja-JP": "ピン留めと最近の項目。スレッドはコーディネーターの隣で開きます。",
            "ko-KR": "고정됨과 최근 항목, 스레드는 코디네이터 옆에서 열려요.",
            "hi-IN": "पिन और हाल के प्रोजेक्ट, थ्रेड कोऑर्डिनेटर के पास खुलते हैं।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "think",
                label: {
                  "en-US": "Planning the work", "es-ES": "Planeo el trabajo", "fr-FR": "Planifie le travail", "de-DE": "Plant die Arbeit", "it-IT": "Pianifico",
                  "pt-BR": "Planejando", "id-ID": "Merencanakan", "ja-JP": "作業を計画中", "ko-KR": "작업 계획 중", "hi-IN": "काम की योजना",
                },
              },
              {
                pose: "code",
                label: {
                  "en-US": "3 threads working", "es-ES": "3 hilos trabajando", "fr-FR": "3 fils en cours", "de-DE": "3 Threads laufen", "it-IT": "3 thread al lavoro",
                  "pt-BR": "3 threads rodando", "id-ID": "3 utas berjalan", "ja-JP": "3スレッド実行中", "ko-KR": "스레드 3개 작업 중", "hi-IN": "3 थ्रेड चल रहे",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Thread resolved", "es-ES": "Hilo resuelto", "fr-FR": "Fil résolu", "de-DE": "Thread erledigt", "it-IT": "Thread risolto",
                  "pt-BR": "Thread resolvida", "id-ID": "Utas selesai", "ja-JP": "スレッド解決", "ko-KR": "스레드 해결", "hi-IN": "थ्रेड हल हुआ",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "An icon for each project", "es-ES": "Icono para cada proyecto", "fr-FR": "Une icône par projet", "de-DE": "Ein Icon pro Projekt",
            "it-IT": "Un'icona per progetto", "pt-BR": "Um ícone por projeto", "id-ID": "Ikon untuk tiap proyek", "ja-JP": "アイコンと色",
            "ko-KR": "프로젝트마다 아이콘", "hi-IN": "हर प्रोजेक्ट का आइकन",
          },
          desc: {
            "en-US": "Claude's 105 icons and 9 colors, picked for you from the name as you type it.",
            "es-ES": "Los 105 iconos y 9 colores de Claude, elegidos solos según el nombre que escribes.",
            "fr-FR": "Les 105 icônes et 9 couleurs de Claude, choisies selon le nom que tu tapes.",
            "de-DE": "Claudes 105 Icons und 9 Farben, passend zum Namen gewählt, während du tippst.",
            "it-IT": "Le 105 icone e 9 colori di Claude, scelti in base al nome mentre lo scrivi.",
            "pt-BR": "Os 105 ícones e 9 cores do Claude, escolhidos pelo nome enquanto você digita.",
            "id-ID": "105 ikon dan 9 warna Claude, dipilih otomatis dari nama yang kamu ketik.",
            "ja-JP": "Claudeの105個のアイコンと9色から、名前に合わせて自動で選びます。",
            "ko-KR": "Claude의 아이콘 105개와 9가지 색 중 이름에 맞게 골라 줘요.",
            "hi-IN": "Claude के 105 आइकन और 9 रंग, नाम लिखते ही अपने-आप चुने जाते हैं।",
          },
          scene: {
            kind: "reactions",
            steps: [
              {
                pose: "celebrate",
                text: {
                  "en-US": "cooking recipes", "es-ES": "recetas de cocina", "fr-FR": "recettes de cuisine", "de-DE": "kochrezepte", "it-IT": "ricette di cucina",
                  "pt-BR": "receitas de cozinha", "id-ID": "resep masakan", "ja-JP": "料理のレシピ", "ko-KR": "요리 레시피", "hi-IN": "खाने की रेसिपी",
                },
              },
              {
                pose: "search",
                text: {
                  "en-US": "bug hunting", "es-ES": "cazar bugs", "fr-FR": "chasse aux bugs", "de-DE": "bugs jagen", "it-IT": "caccia ai bug",
                  "pt-BR": "caça aos bugs", "id-ID": "berburu bug", "ja-JP": "バグ探し", "ko-KR": "버그 잡기", "hi-IN": "बग की खोज",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Connect GitHub", "es-ES": "Conecta GitHub", "fr-FR": "Connecte GitHub", "de-DE": "GitHub verbinden",
            "it-IT": "Collega GitHub", "pt-BR": "Conecte o GitHub", "id-ID": "Hubungkan GitHub", "ja-JP": "GitHubを接続",
            "ko-KR": "GitHub 연결", "hi-IN": "GitHub जोड़ें",
          },
          desc: {
            "en-US": "When you create a project, search your repositories and pick one.",
            "es-ES": "Al crear un proyecto, busca entre tus repositorios y elige uno.",
            "fr-FR": "En créant un projet, cherche dans tes dépôts et choisis-en un.",
            "de-DE": "Beim Erstellen eines Projekts deine Repositorys durchsuchen und eins wählen.",
            "it-IT": "Quando crei un progetto, cerca tra i tuoi repository e scegline uno.",
            "pt-BR": "Ao criar um projeto, busque nos seus repositórios e escolha um.",
            "id-ID": "Saat membuat proyek, cari repositori kamu dan pilih satu.",
            "ja-JP": "プロジェクト作成時に、自分のリポジトリを検索して選べます。",
            "ko-KR": "프로젝트를 만들 때 내 저장소를 검색해 고를 수 있어요.",
            "hi-IN": "प्रोजेक्ट बनाते समय अपनी रिपॉज़िटरी खोजें और एक चुनें।",
          },
          scene: {
            kind: "reply",
            quote: {
              "en-US": "Build on my repository", "es-ES": "Parte de mi repositorio", "fr-FR": "Pars de mon dépôt", "de-DE": "Nimm mein Repository",
              "it-IT": "Parti dal mio repository", "pt-BR": "Comece pelo meu repositório", "id-ID": "Mulai dari repositoriku", "ja-JP": "私のリポジトリから始めて",
              "ko-KR": "내 저장소에서 시작해 줘", "hi-IN": "मेरी रिपॉज़िटरी से शुरू करो",
            },
            attach: [{ icon: "git", label: "my-app" }],
          },
        },
        {
          title: {
            "en-US": "Shared memory", "es-ES": "Memoria compartida", "fr-FR": "Mémoire partagée", "de-DE": "Geteiltes Gedächtnis",
            "it-IT": "Memoria condivisa", "pt-BR": "Memória compartilhada", "id-ID": "Memori bersama", "ja-JP": "共有メモリー",
            "ko-KR": "공유 메모리", "hi-IN": "साझा मेमोरी",
          },
          desc: {
            "en-US": "Every thread reads the project's MEMORY.md, and any of them can save notes.",
            "es-ES": "Todos los hilos leen el MEMORY.md del proyecto y cualquiera puede guardar notas.",
            "fr-FR": "Chaque fil lit le MEMORY.md du projet et peut y enregistrer des notes.",
            "de-DE": "Jeder Thread liest die MEMORY.md des Projekts und kann Notizen speichern.",
            "it-IT": "Ogni thread legge il MEMORY.md del progetto e può salvare note.",
            "pt-BR": "Todas as threads leem o MEMORY.md do projeto e podem salvar notas.",
            "id-ID": "Semua utas membaca MEMORY.md proyek dan bisa menyimpan catatan.",
            "ja-JP": "すべてのスレッドがプロジェクトの MEMORY.md を読み、メモを残せます。",
            "ko-KR": "모든 스레드가 프로젝트의 MEMORY.md를 읽고 메모를 남길 수 있어요.",
            "hi-IN": "हर थ्रेड प्रोजेक्ट की MEMORY.md पढ़ता है और नोट्स सहेज सकता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "search",
                label: {
                  "en-US": "Reading memory", "es-ES": "Leo MEMORY.md", "fr-FR": "Lit MEMORY.md", "de-DE": "Liest MEMORY.md", "it-IT": "Leggo MEMORY.md",
                  "pt-BR": "Lendo MEMORY.md", "id-ID": "Baca MEMORY.md", "ja-JP": "MEMORY.md を読む", "ko-KR": "MEMORY.md 읽는 중", "hi-IN": "MEMORY.md पढ़ रहा",
                },
              },
              {
                pose: "code",
                label: {
                  "en-US": "Saving a note", "es-ES": "Guardo una nota", "fr-FR": "Enregistre une note", "de-DE": "Speichert Notiz", "it-IT": "Salvo una nota",
                  "pt-BR": "Salvando nota", "id-ID": "Menyimpan catatan", "ja-JP": "メモを保存中", "ko-KR": "메모 저장 중", "hi-IN": "नोट सहेज रहा",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "Sessions and replies.", "es-ES": "Sesiones y respuestas.", "fr-FR": "Sessions et réponses.", "de-DE": "Sitzungen und Antworten.", "it-IT": "Sessioni e risposte.",
            "pt-BR": "Sessões e respostas.", "id-ID": "Sesi dan jawaban.", "ja-JP": "セッションと返信。", "ko-KR": "세션과 답변.", "hi-IN": "सेशन और जवाब।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "fixed",
                text: {
                  "en-US": "Each session keeps its own effort level.",
                  "es-ES": "Cada sesión guarda su propio nivel de esfuerzo.",
                  "fr-FR": "Chaque session garde son propre niveau d'effort.",
                  "de-DE": "Jede Sitzung behält ihren eigenen Aufwand.",
                  "it-IT": "Ogni sessione mantiene il proprio livello di sforzo.",
                  "pt-BR": "Cada sessão guarda seu próprio nível de esforço.",
                  "id-ID": "Tiap sesi menyimpan tingkat upayanya sendiri.",
                  "ja-JP": "努力度はセッションごとに保存されます。",
                  "ko-KR": "세션마다 노력 수준이 따로 저장돼요.",
                  "hi-IN": "हर सेशन अपना प्रयास स्तर खुद रखता है।",
                },
              },
              {
                tag: "fixed",
                text: {
                  "en-US": "The final message no longer gets lost after the summary card.",
                  "es-ES": "El mensaje final ya no se pierde tras la tarjeta de resumen.",
                  "fr-FR": "Le dernier message ne se perd plus après la carte de résumé.",
                  "de-DE": "Die Schlussnachricht nach der Zusammenfassung bleibt erhalten.",
                  "it-IT": "Il messaggio finale non si perde più dopo il riepilogo.",
                  "pt-BR": "A mensagem final não se perde mais após o cartão de resumo.",
                  "id-ID": "Pesan terakhir tak lagi hilang setelah kartu ringkasan.",
                  "ja-JP": "まとめカードの後の最後のメッセージが消えなくなりました。",
                  "ko-KR": "요약 카드 뒤의 마지막 메시지가 더 이상 사라지지 않아요.",
                  "hi-IN": "सारांश कार्ड के बाद आखिरी संदेश अब गायब नहीं होता।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.77",
    date: "December 4, 2026",
    improved: [
      "Agents now always answer in the language of your latest message, also in their progress updates partway through long tasks and in their reasoning, and switch as soon as you do.",
      "The sessions and project threads an agent opens or messages are written in your language, so you can follow them when you open them.",
      "When it plans a short, the agent fills each place with wind, plants, weather, animals and people walking.",
    ],
    fixed: [
      "Claude Code sessions no longer write their answer twice at the end of a task, which also saves two model calls each time.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Always in your language", "es-ES": "Siempre en tu idioma", "fr-FR": "Toujours dans ta langue", "de-DE": "Immer in deiner Sprache",
            "it-IT": "Sempre nella tua lingua", "pt-BR": "Sempre no seu idioma", "id-ID": "Selalu dalam bahasamu", "ja-JP": "いつもあなたの言語で",
            "ko-KR": "언제나 당신의 언어로", "hi-IN": "हमेशा आपकी भाषा में",
          },
          desc: {
            "en-US": "Agents follow the language you write in, also in updates during long tasks.",
            "es-ES": "Los agentes siguen el idioma en que escribes, también en las tareas largas.",
            "fr-FR": "Les agents suivent ta langue, même pendant les longues tâches.",
            "de-DE": "Agenten folgen deiner Sprache, auch bei langen Aufgaben.",
            "it-IT": "Gli agenti seguono la tua lingua, anche nei compiti lunghi.",
            "pt-BR": "Os agentes seguem o idioma em que você escreve, até em tarefas longas.",
            "id-ID": "Agen mengikuti bahasa yang kamu pakai, juga di tugas panjang.",
            "ja-JP": "書いた言語で返答。長い作業の途中もそのままです。",
            "ko-KR": "쓰는 언어로 답해요. 긴 작업 중에도 그대로예요.",
            "hi-IN": "एजेंट आपकी भाषा में जवाब देते हैं, लंबे काम में भी।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "think",
                label: {
                  "en-US": "Thinking…", "es-ES": "Pensando…", "fr-FR": "Réflexion…", "de-DE": "Denkt nach…", "it-IT": "Penso…",
                  "pt-BR": "Pensando…", "id-ID": "Berpikir…", "ja-JP": "考え中…", "ko-KR": "생각 중…", "hi-IN": "सोच रहा है…",
                },
              },
              {
                pose: "search",
                label: {
                  "en-US": "Reading 12 files", "es-ES": "Leo 12 archivos", "fr-FR": "Lit 12 fichiers", "de-DE": "Liest 12 Dateien", "it-IT": "Leggo 12 file",
                  "pt-BR": "Lendo 12 arquivos", "id-ID": "Membaca 12 file", "ja-JP": "12ファイルを読む", "ko-KR": "파일 12개 읽는 중", "hi-IN": "12 फ़ाइलें पढ़ रहा",
                },
              },
              {
                pose: "code",
                label: {
                  "en-US": "Editing scenes", "es-ES": "Edito escenas", "fr-FR": "Modifie les scènes", "de-DE": "Ändert Szenen", "it-IT": "Modifico scene",
                  "pt-BR": "Editando cenas", "id-ID": "Mengedit adegan", "ja-JP": "シーンを編集中", "ko-KR": "장면 편집 중", "hi-IN": "दृश्य बदल रहा",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Each answer, once", "es-ES": "Cada respuesta, una vez", "fr-FR": "Une seule réponse", "de-DE": "Jede Antwort einmal",
            "it-IT": "Una risposta, una volta", "pt-BR": "Cada resposta, uma vez", "id-ID": "Tiap jawaban, sekali", "ja-JP": "回答は一度だけ",
            "ko-KR": "답은 한 번만", "hi-IN": "हर जवाब एक बार",
          },
          desc: {
            "en-US": "Claude Code no longer repeats its answer at the end of a task: two calls saved.",
            "es-ES": "Claude Code ya no repite la respuesta al acabar una tarea: dos llamadas menos.",
            "fr-FR": "Claude Code ne répète plus sa réponse en fin de tâche : deux appels en moins.",
            "de-DE": "Claude Code wiederholt am Ende keine Antwort mehr: zwei Aufrufe gespart.",
            "it-IT": "Claude Code non ripete più la risposta a fine compito: due chiamate in meno.",
            "pt-BR": "O Claude Code não repete mais a resposta no fim: duas chamadas a menos.",
            "id-ID": "Claude Code tak lagi mengulang jawaban di akhir tugas: hemat dua panggilan.",
            "ja-JP": "Claude Code が最後に回答を繰り返さず、呼び出しを2回節約。",
            "ko-KR": "Claude Code가 끝에 답을 반복하지 않아 호출 두 번을 아껴요.",
            "hi-IN": "Claude Code अब अंत में जवाब नहीं दोहराता: दो कॉल की बचत।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "code",
                label: {
                  "en-US": "Writing the answer", "es-ES": "Escribo la respuesta", "fr-FR": "Rédige la réponse", "de-DE": "Schreibt Antwort", "it-IT": "Scrivo la risposta",
                  "pt-BR": "Escrevendo", "id-ID": "Menulis jawaban", "ja-JP": "回答を作成中", "ko-KR": "답 작성 중", "hi-IN": "जवाब लिख रहा",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Done", "es-ES": "Listo", "fr-FR": "Terminé", "de-DE": "Fertig", "it-IT": "Fatto",
                  "pt-BR": "Pronto", "id-ID": "Selesai", "ja-JP": "完了", "ko-KR": "완료", "hi-IN": "हो गया",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "Sessions and shorts.", "es-ES": "Sesiones y shorts.", "fr-FR": "Sessions et shorts.", "de-DE": "Sitzungen und Shorts.", "it-IT": "Sessioni e short.",
            "pt-BR": "Sessões e shorts.", "id-ID": "Sesi dan shorts.", "ja-JP": "セッションとショート動画。", "ko-KR": "세션과 쇼츠.", "hi-IN": "सेशन और शॉर्ट्स।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "improved",
                text: {
                  "en-US": "New sessions an agent opens get their task in your language.",
                  "es-ES": "Las sesiones que abre un agente reciben la tarea en tu idioma.",
                  "fr-FR": "Les sessions qu'ouvre un agent ont leur tâche dans ta langue.",
                  "de-DE": "Neue Sitzungen bekommen ihre Aufgabe in deiner Sprache.",
                  "it-IT": "Le nuove sessioni ricevono il compito nella tua lingua.",
                  "pt-BR": "Novas sessões recebem a tarefa no seu idioma.",
                  "id-ID": "Sesi baru dari agen menerima tugas dalam bahasamu.",
                  "ja-JP": "新しいセッションにもあなたの言語で依頼します。",
                  "ko-KR": "새 세션도 당신의 언어로 일을 받아요.",
                  "hi-IN": "नई सेशन को काम आपकी भाषा में मिलता है।",
                },
              },
              {
                tag: "improved",
                text: {
                  "en-US": "Shorts fill each place with wind, plants, weather and animals.",
                  "es-ES": "Los shorts llenan cada lugar con viento, plantas y animales.",
                  "fr-FR": "Les shorts remplissent chaque lieu de vent, plantes et animaux.",
                  "de-DE": "Shorts füllen jeden Ort mit Wind, Pflanzen und Tieren.",
                  "it-IT": "Gli short riempiono ogni luogo di vento, piante e animali.",
                  "pt-BR": "Os shorts enchem cada lugar com vento, plantas e animais.",
                  "id-ID": "Shorts mengisi tiap tempat dengan angin, tanaman, dan hewan.",
                  "ja-JP": "ショートの各場所に風、植物、天気、動物が入ります。",
                  "ko-KR": "쇼츠의 모든 장소에 바람, 식물, 동물이 들어가요.",
                  "hi-IN": "शॉर्ट्स की हर जगह में हवा, पौधे और जानवर।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.76",
    date: "December 4, 2026",
    added: [
      "Real sound effects: the agent records each one once with your ElevenLabs key and keeps it in your sound library, so every video reuses it. It can also record a sound the list doesn't have, from a description.",
      "ElevenLabs voices take their own settings: stability, similarity, style and effects like an old radio or a phone, for the narrator or for each character.",
      "With ElevenLabs v4 and v3, tags like [laughs], [whispers] or [excited] set how a line is said, and they never show in the captions.",
      "3D scenes get weather: rain with splashes and puddles, storm clouds, and lightning that lights up the scene.",
      "One wind moves the grass, the trees and the characters' hair together, and trees are made of real-looking leaves.",
      "3D animals that walk without sliding: dogs and cats in several coats, and birds from sparrows to hens, ducks, geese, owls and parrots.",
      "Choose the YouTube category when you publish a video.",
    ],
    improved: [
      "A character's hand closes around whatever it holds, a glass, a magnifier or a sheet of paper, and arms come out of the shoulder from every side.",
      "A video sent to YouTube no longer leaves gigabytes behind: its drafts and caches are cleared, and old caches of every project are swept.",
    ],
    fixed: [
      "A hand raised to the mouth or an eye no longer covers the face.",
      "Long hair is drawn behind the body instead of looking like a beard.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Real sound effects", "es-ES": "Sonidos reales", "fr-FR": "De vrais effets sonores", "de-DE": "Echte Soundeffekte",
            "it-IT": "Effetti sonori veri", "pt-BR": "Efeitos sonoros reais", "id-ID": "Efek suara asli", "ja-JP": "本物の効果音",
            "ko-KR": "진짜 효과음", "hi-IN": "असली साउंड इफ़ेक्ट",
          },
          desc: {
            "en-US": "Recorded once with your ElevenLabs key and kept for every video.",
            "es-ES": "Se graban una vez con tu clave de ElevenLabs y sirven para todos tus videos.",
            "fr-FR": "Enregistrés une fois avec ta clé ElevenLabs, gardés pour chaque vidéo.",
            "de-DE": "Einmal mit deinem ElevenLabs-Schlüssel aufgenommen, für jedes Video.",
            "it-IT": "Registrati una volta con la tua chiave ElevenLabs, per ogni video.",
            "pt-BR": "Gravados uma vez com sua chave da ElevenLabs, para todos os vídeos.",
            "id-ID": "Direkam sekali dengan kunci ElevenLabs-mu, dipakai di semua video.",
            "ja-JP": "ElevenLabsのキーで一度録音し、すべての動画で使えます。",
            "ko-KR": "ElevenLabs 키로 한 번 녹음해 모든 영상에 써요.",
            "hi-IN": "आपकी ElevenLabs कुंजी से एक बार रिकॉर्ड, हर वीडियो में काम आते हैं।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "think",
                label: {
                  "en-US": "Recording thunder", "es-ES": "Grabando un trueno", "fr-FR": "Enregistre l'orage", "de-DE": "Nimmt Donner auf", "it-IT": "Registra un tuono",
                  "pt-BR": "Gravando trovão", "id-ID": "Merekam guntur", "ja-JP": "雷の音を録音中", "ko-KR": "천둥 녹음 중", "hi-IN": "गरज रिकॉर्ड हो रही",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "In your library", "es-ES": "En tu biblioteca", "fr-FR": "Gardé pour toi", "de-DE": "Gespeichert", "it-IT": "Nella tua libreria",
                  "pt-BR": "Na sua biblioteca", "id-ID": "Di pustakamu", "ja-JP": "ライブラリに保存", "ko-KR": "라이브러리에 저장", "hi-IN": "लाइब्रेरी में सहेजा",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Voices that laugh", "es-ES": "Voces que se ríen", "fr-FR": "Des voix qui rient", "de-DE": "Stimmen, die lachen",
            "it-IT": "Voci che ridono", "pt-BR": "Vozes que riem", "id-ID": "Suara yang tertawa", "ja-JP": "笑う声",
            "ko-KR": "웃는 목소리", "hi-IN": "हँसती आवाज़ें",
          },
          desc: {
            "en-US": "Tags like [laughs] or [whispers] set how ElevenLabs v4 says a line.",
            "es-ES": "Etiquetas como [laughs] o [whispers] marcan cómo dice ElevenLabs v4 cada frase.",
            "fr-FR": "Des balises comme [laughs] ou [whispers] règlent le ton d'ElevenLabs v4.",
            "de-DE": "Tags wie [laughs] oder [whispers] steuern, wie ElevenLabs v4 spricht.",
            "it-IT": "Tag come [laughs] o [whispers] decidono come parla ElevenLabs v4.",
            "pt-BR": "Tags como [laughs] ou [whispers] definem como o ElevenLabs v4 fala.",
            "id-ID": "Tag seperti [laughs] atau [whispers] mengatur cara ElevenLabs v4 bicara.",
            "ja-JP": "[laughs] や [whispers] のタグでElevenLabs v4の話し方を指定。",
            "ko-KR": "[laughs], [whispers] 태그로 ElevenLabs v4의 말투를 정해요.",
            "hi-IN": "[laughs] या [whispers] जैसे टैग से ElevenLabs v4 का लहजा तय करें।",
          },
          scene: {
            kind: "reply",
            quote: {
              "en-US": "[laughs] You have to hear this", "es-ES": "[laughs] Tienes que oír esto", "fr-FR": "[laughs] Écoute ça",
              "de-DE": "[laughs] Hör dir das an", "it-IT": "[laughs] Devi sentire questa", "pt-BR": "[laughs] Você precisa ouvir",
              "id-ID": "[laughs] Dengar ini", "ja-JP": "[laughs] これ聞いて", "ko-KR": "[laughs] 이거 들어 봐", "hi-IN": "[laughs] ये सुनो",
            },
            voice: true,
          },
        },
        {
          title: {
            "en-US": "Rain, wind and animals", "es-ES": "Lluvia, viento y animales", "fr-FR": "Pluie, vent et animaux", "de-DE": "Regen, Wind und Tiere",
            "it-IT": "Pioggia, vento, animali", "pt-BR": "Chuva, vento e animais", "id-ID": "Hujan, angin, hewan", "ja-JP": "雨・風・動物",
            "ko-KR": "비, 바람, 동물", "hi-IN": "बारिश, हवा और जानवर",
          },
          desc: {
            "en-US": "3D scenes get storms, wind in the trees, and dogs, cats and birds that walk.",
            "es-ES": "Escenas 3D con tormentas, viento en los árboles y perros, gatos y aves que caminan.",
            "fr-FR": "Scènes 3D avec orages, vent dans les arbres, chiens, chats et oiseaux qui marchent.",
            "de-DE": "3D-Szenen mit Gewitter, Wind und laufenden Hunden, Katzen und Vögeln.",
            "it-IT": "Scene 3D con temporali, vento tra gli alberi, cani, gatti e uccelli che camminano.",
            "pt-BR": "Cenas 3D com tempestades, vento nas árvores e cães, gatos e aves que andam.",
            "id-ID": "Adegan 3D dengan badai, angin di pohon, serta anjing, kucing, dan burung.",
            "ja-JP": "3Dシーンに嵐、木々を揺らす風、歩く犬・猫・鳥が加わりました。",
            "ko-KR": "3D 장면에 폭풍, 나무를 흔드는 바람, 걷는 개·고양이·새가 생겼어요.",
            "hi-IN": "3D दृश्यों में तूफ़ान, पेड़ों में हवा और चलते कुत्ते, बिल्लियाँ, पक्षी।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "code",
                label: {
                  "en-US": "Adding rain", "es-ES": "Pone lluvia", "fr-FR": "Ajoute la pluie", "de-DE": "Fügt Regen hinzu", "it-IT": "Aggiunge pioggia",
                  "pt-BR": "Põe chuva", "id-ID": "Menambah hujan", "ja-JP": "雨を追加中", "ko-KR": "비 추가 중", "hi-IN": "बारिश जोड़ रहा",
                },
              },
              {
                pose: "surprised",
                label: {
                  "en-US": "Lightning!", "es-ES": "¡Un rayo!", "fr-FR": "Un éclair !", "de-DE": "Ein Blitz!", "it-IT": "Un fulmine!",
                  "pt-BR": "Um raio!", "id-ID": "Petir!", "ja-JP": "雷だ！", "ko-KR": "번개다!", "hi-IN": "बिजली!",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "A dog walks in", "es-ES": "Entra un perro", "fr-FR": "Un chien arrive", "de-DE": "Ein Hund kommt", "it-IT": "Arriva un cane",
                  "pt-BR": "Chega um cachorro", "id-ID": "Anjing datang", "ja-JP": "犬が登場", "ko-KR": "강아지 등장", "hi-IN": "कुत्ता आया",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "More for your videos.", "es-ES": "Más para tus videos.", "fr-FR": "Encore plus pour tes vidéos.", "de-DE": "Mehr für deine Videos.", "it-IT": "Altro per i tuoi video.",
            "pt-BR": "Mais para seus vídeos.", "id-ID": "Lebih banyak untuk videomu.", "ja-JP": "動画づくりがさらに便利に。", "ko-KR": "영상을 위한 더 많은 기능.", "hi-IN": "आपके वीडियो के लिए और भी।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "new",
                text: {
                  "en-US": "Pick the YouTube category when you publish.",
                  "es-ES": "Elige la categoría de YouTube al publicar.",
                  "fr-FR": "Choisis la catégorie YouTube en publiant.",
                  "de-DE": "YouTube-Kategorie beim Hochladen wählen.",
                  "it-IT": "Scegli la categoria YouTube quando pubblichi.",
                  "pt-BR": "Escolha a categoria do YouTube ao publicar.",
                  "id-ID": "Pilih kategori YouTube saat mengunggah.",
                  "ja-JP": "公開時にYouTubeのカテゴリを選べます。",
                  "ko-KR": "게시할 때 YouTube 카테고리를 골라요.",
                  "hi-IN": "प्रकाशित करते समय YouTube श्रेणी चुनें।",
                },
              },
              {
                tag: "improved",
                text: {
                  "en-US": "Hands hold any object, and arms look right from every side.",
                  "es-ES": "Las manos agarran cualquier objeto y los brazos salen bien.",
                  "fr-FR": "Les mains tiennent tout objet, les bras sont bien placés.",
                  "de-DE": "Hände greifen alles, Arme sitzen von jeder Seite.",
                  "it-IT": "Le mani tengono ogni oggetto, le braccia sono giuste.",
                  "pt-BR": "As mãos seguram qualquer objeto e os braços ficam certos.",
                  "id-ID": "Tangan memegang benda apa pun, lengan tampak pas.",
                  "ja-JP": "手がどんな物もつかみ、腕も自然になりました。",
                  "ko-KR": "손이 어떤 물건이든 잡고 팔도 자연스러워요.",
                  "hi-IN": "हाथ हर चीज़ पकड़ते हैं, बाहें हर तरफ़ से सही।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.75",
    date: "December 3, 2026",
    added: [
      "The agent checks its videos by itself: it draws every frame once and finds heads and hands cut by the edge, captions over a face, arms that jump, feet that slide, characters that appear or vanish, black or frozen frames, and sound that rises at the end.",
      "A second look: a model of yours that takes video watches the draft moving and says what looks wrong. You name the model, and the draft is sent to its company.",
      "The storyboard: one picture with a frame of each shot and the words said over it. For a short, the agent shows you three openings and the storyboard before it animates.",
    ],
    improved: [
      "Reviewing a video is many times faster: the frames drawn for the check are kept, and each sheet of 24 frames then takes a couple of seconds instead of about half a minute.",
      "3D characters go from a walk to a run little by little, and a run's arms read well from every side.",
      "Nyxs knows that Qwen 4 models take video.",
    ],
    fixed: [
      "A 3D scene no longer goes blank while it plays in the editor, nor flashes at each cut.",
      "The music made for a video stays under the voice until the last frame.",
      "Several reviews of one video asked at the same time wait their turn instead of failing.",
      "Two copies of Nyxs open at once no longer take each other's video engine away.",
      "A video too big for Qwen's limit is watched as frames instead of being turned down.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Videos that check out", "es-ES": "Videos sin fallos", "fr-FR": "Des vidéos vérifiées", "de-DE": "Geprüfte Videos",
            "it-IT": "Video controllati", "pt-BR": "Vídeos conferidos", "id-ID": "Video diperiksa", "ja-JP": "動画を自動チェック",
            "ko-KR": "영상 자동 점검", "hi-IN": "वीडियो की जाँच",
          },
          desc: {
            "en-US": "The agent checks every frame and finds cut hands, jumps and hidden faces.",
            "es-ES": "El agente mira cada fotograma: manos cortadas, saltos y caras tapadas.",
            "fr-FR": "L'agent vérifie chaque image : mains coupées, sauts, visages cachés.",
            "de-DE": "Der Agent prüft jedes Bild: Hände, Sprünge, verdeckte Gesichter.",
            "it-IT": "L'agente controlla ogni fotogramma: mani tagliate, salti, volti coperti.",
            "pt-BR": "O agente confere cada quadro: mãos cortadas, saltos e rostos cobertos.",
            "id-ID": "Agen memeriksa tiap frame: tangan terpotong, lompatan, wajah tertutup.",
            "ja-JP": "全フレームを調べ、切れた手や飛び、隠れた顔を見つけます。",
            "ko-KR": "모든 프레임을 살펴 잘린 손, 튐, 가린 얼굴을 찾아요.",
            "hi-IN": "एजेंट हर फ़्रेम जाँचकर कटे हाथ और ढके चेहरे खोजता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "search",
                label: {
                  "en-US": "Checking frame 480", "es-ES": "Mira el cuadro 480", "fr-FR": "Vérifie l'image 480", "de-DE": "Prüft Bild 480", "it-IT": "Controlla il 480",
                  "pt-BR": "Vê o quadro 480", "id-ID": "Cek frame 480", "ja-JP": "480枚目を確認中", "ko-KR": "480번째 확인 중", "hi-IN": "फ़्रेम 480 जाँच में",
                },
              },
              {
                pose: "code",
                label: {
                  "en-US": "Fixing shot 7", "es-ES": "Arregla el plano 7", "fr-FR": "Corrige le plan 7", "de-DE": "Korrigiert Szene 7", "it-IT": "Corregge la scena 7",
                  "pt-BR": "Corrige a cena 7", "id-ID": "Perbaiki adegan 7", "ja-JP": "シーン7を修正中", "ko-KR": "장면 7 고치는 중", "hi-IN": "दृश्य 7 ठीक हो रहा",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "All clear", "es-ES": "Todo bien", "fr-FR": "Tout est bon", "de-DE": "Alles gut", "it-IT": "Tutto a posto",
                  "pt-BR": "Tudo certo", "id-ID": "Semua beres", "ja-JP": "問題なし", "ko-KR": "문제 없음", "hi-IN": "सब ठीक है",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "A second look", "es-ES": "Una segunda mirada", "fr-FR": "Un second regard", "de-DE": "Ein zweiter Blick",
            "it-IT": "Un secondo sguardo", "pt-BR": "Um segundo olhar", "id-ID": "Pandangan kedua", "ja-JP": "もう一度の確認",
            "ko-KR": "한 번 더 보기", "hi-IN": "एक और नज़र",
          },
          desc: {
            "en-US": "A model you choose watches the draft moving and says what looks wrong.",
            "es-ES": "Un modelo que tú eliges ve el borrador en movimiento y dice qué falla.",
            "fr-FR": "Un modèle de ton choix regarde le brouillon et dit ce qui cloche.",
            "de-DE": "Ein Modell deiner Wahl sieht den Entwurf und sagt, was nicht stimmt.",
            "it-IT": "Un modello scelto da te guarda la bozza e dice cosa non va.",
            "pt-BR": "Um modelo que você escolhe assiste ao rascunho e diz o que falha.",
            "id-ID": "Model pilihanmu menonton draf dan menyebut apa yang salah.",
            "ja-JP": "選んだモデルが下書きを見て、おかしな点を伝えます。",
            "ko-KR": "고른 모델이 초안을 보고 이상한 점을 알려줘요.",
            "hi-IN": "आपका चुना मॉडल ड्राफ़्ट देखकर कमियाँ बताता है।",
          },
          scene: {
            kind: "reply",
            quote: {
              "en-US": "The car looks parked", "es-ES": "El coche parece parado", "fr-FR": "La voiture semble à l'arrêt", "de-DE": "Das Auto wirkt geparkt",
              "it-IT": "L'auto sembra ferma", "pt-BR": "O carro parece parado", "id-ID": "Mobilnya tampak diam", "ja-JP": "車が止まって見える",
              "ko-KR": "차가 멈춰 보여요", "hi-IN": "कार रुकी दिखती है",
            },
            attach: [{ icon: "image", label: "draft.mp4" }],
          },
        },
        {
          title: {
            "en-US": "The storyboard first", "es-ES": "Primero, las tomas", "fr-FR": "D'abord, le storyboard", "de-DE": "Erst das Storyboard",
            "it-IT": "Prima lo storyboard", "pt-BR": "Primeiro, o storyboard", "id-ID": "Storyboard dulu", "ja-JP": "まず絵コンテから",
            "ko-KR": "먼저 스토리보드", "hi-IN": "पहले स्टोरीबोर्ड",
          },
          desc: {
            "en-US": "Choose among three openings and see every shot before it's animated.",
            "es-ES": "Elige entre tres comienzos y mira cada toma antes de animarla.",
            "fr-FR": "Choisis parmi trois débuts et vois chaque plan avant l'animation.",
            "de-DE": "Wähle aus drei Anfängen und sieh jede Szene vor der Animation.",
            "it-IT": "Scegli tra tre inizi e guarda ogni scena prima di animarla.",
            "pt-BR": "Escolha entre três começos e veja cada cena antes de animar.",
            "id-ID": "Pilih dari tiga pembuka dan lihat tiap adegan sebelum dianimasikan.",
            "ja-JP": "3つの冒頭から選び、動かす前に全シーンを確認できます。",
            "ko-KR": "세 가지 시작 중에 고르고, 움직이기 전에 모든 장면을 봐요.",
            "hi-IN": "तीन शुरुआतों में से चुनें, हर दृश्य पहले ही देख लें।",
          },
          scene: { kind: "icon", icon: "layers" },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "More for your videos.", "es-ES": "Más para tus videos.", "fr-FR": "Encore plus pour tes vidéos.", "de-DE": "Mehr für deine Videos.", "it-IT": "Altro per i tuoi video.",
            "pt-BR": "Mais para seus vídeos.", "id-ID": "Lebih banyak untuk videomu.", "ja-JP": "動画づくりがさらに便利に。", "ko-KR": "영상을 위한 더 많은 기능.", "hi-IN": "आपके वीडियो के लिए और भी।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "improved",
                text: {
                  "en-US": "3D characters start to run smoothly.",
                  "es-ES": "Los personajes 3D echan a correr sin saltos.",
                  "fr-FR": "Les persos 3D se mettent à courir sans à-coup.",
                  "de-DE": "3D-Figuren laufen ohne Ruckeln los.",
                  "it-IT": "I personaggi 3D iniziano a correre senza scatti.",
                  "pt-BR": "Os personagens 3D começam a correr sem saltos.",
                  "id-ID": "Tokoh 3D mulai berlari dengan mulus.",
                  "ja-JP": "3Dキャラがなめらかに走り出します。",
                  "ko-KR": "3D 캐릭터가 부드럽게 달리기 시작해요.",
                  "hi-IN": "3D पात्र सहजता से दौड़ना शुरू करते हैं।",
                },
              },
              {
                tag: "fixed",
                text: {
                  "en-US": "3D scenes no longer go blank while playing.",
                  "es-ES": "Las escenas 3D ya no se quedan en blanco.",
                  "fr-FR": "Les scènes 3D ne deviennent plus vides.",
                  "de-DE": "3D-Szenen werden beim Abspielen nicht mehr leer.",
                  "it-IT": "Le scene 3D non restano più vuote.",
                  "pt-BR": "As cenas 3D não ficam mais em branco.",
                  "id-ID": "Adegan 3D tidak lagi kosong saat diputar.",
                  "ja-JP": "再生中に3Dシーンが消えなくなりました。",
                  "ko-KR": "재생 중 3D 장면이 비지 않아요.",
                  "hi-IN": "चलते समय 3D दृश्य अब ख़ाली नहीं होते।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.74",
    date: "December 3, 2026",
    added: [
      "Animated shorts in the Video view: ask the agent for one and it makes it with 3D characters and places drawn with ink outlines and long shadows, from the idea and its sources to the script, the voice, the captions and the sound.",
      "Voices for your videos: a free English voice that runs on your computer, or ElevenLabs and Cartesia with your own key, in Settings > Voice. A paid voice says what it costs and waits for your OK.",
      "Publish to YouTube, from a video's menu or a finished render: Nyxs checks the file, you read the title, the description and the sources, and only your click uploads it, private by default. You connect your own Google project once.",
      "Channel memory: the agent remembers your channel's stories and its publishing plan, and shows what YouTube says about each video.",
      "Sound effects made by the agent, and videos leveled to the volume YouTube plays at.",
    ],
    improved: [
      "Renders draw the picture with the graphics card whenever they can, and the list of renders says when one falls back to the CPU and why.",
      "In a dialog, Escape closes an open list of options first, and the dialog with the next press.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Animated shorts", "es-ES": "Shorts animados", "fr-FR": "Shorts animés", "de-DE": "Animierte Shorts",
            "it-IT": "Short animati", "pt-BR": "Shorts animados", "id-ID": "Short animasi", "ja-JP": "アニメのショート動画",
            "ko-KR": "애니메이션 쇼츠", "hi-IN": "एनिमेटेड शॉर्ट्स",
          },
          desc: {
            "en-US": "Ask for a story: the agent makes it with 3D characters, voice and sound.",
            "es-ES": "Pide una historia: el agente la hace con personajes 3D, voz y sonido.",
            "fr-FR": "Demande une histoire : l'agent la crée avec persos 3D, voix et son.",
            "de-DE": "Frag nach einer Geschichte: mit 3D-Figuren, Stimme und Ton.",
            "it-IT": "Chiedi una storia: l'agente la crea con personaggi 3D, voce e suono.",
            "pt-BR": "Peça uma história: o agente a faz com personagens 3D, voz e som.",
            "id-ID": "Minta sebuah cerita: agen membuatnya dengan tokoh 3D, suara, dan efek.",
            "ja-JP": "物語を頼むと、3Dキャラ、声、音つきで作ります。",
            "ko-KR": "이야기를 부탁하면 3D 캐릭터, 목소리, 소리로 만들어요.",
            "hi-IN": "कहानी माँगें: एजेंट 3D पात्र, आवाज़ और ध्वनि के साथ बनाता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "think",
                label: {
                  "en-US": "Writing the script", "es-ES": "Escribe el guion", "fr-FR": "Écrit le script", "de-DE": "Schreibt das Skript", "it-IT": "Scrive il copione",
                  "pt-BR": "Escreve o roteiro", "id-ID": "Menulis naskah", "ja-JP": "台本を作成中", "ko-KR": "대본 쓰는 중", "hi-IN": "स्क्रिप्ट लिख रहा है",
                },
              },
              {
                pose: "code",
                label: {
                  "en-US": "Drawing shot 7", "es-ES": "Dibuja el plano 7", "fr-FR": "Dessine le plan 7", "de-DE": "Zeichnet Szene 7", "it-IT": "Disegna la scena 7",
                  "pt-BR": "Desenha a cena 7", "id-ID": "Adegan 7", "ja-JP": "シーン7を作画中", "ko-KR": "장면 7 그리는 중", "hi-IN": "दृश्य 7 बना रहा है",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Draft ready", "es-ES": "Borrador listo", "fr-FR": "Brouillon prêt", "de-DE": "Entwurf fertig", "it-IT": "Bozza pronta",
                  "pt-BR": "Rascunho pronto", "id-ID": "Draf siap", "ja-JP": "下書き完成", "ko-KR": "초안 완성", "hi-IN": "ड्राफ़्ट तैयार",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "A voice for your videos", "es-ES": "Voz para tus videos", "fr-FR": "Une voix pour tes vidéos", "de-DE": "Stimmen für Videos",
            "it-IT": "Una voce ai tuoi video", "pt-BR": "Voz para seus vídeos", "id-ID": "Suara untuk videomu", "ja-JP": "動画に声をつける",
            "ko-KR": "영상에 목소리를", "hi-IN": "वीडियो के लिए आवाज़",
          },
          desc: {
            "en-US": "A free English voice on your computer, or ElevenLabs and Cartesia with your key.",
            "es-ES": "Una voz gratis en inglés en tu equipo, o ElevenLabs y Cartesia con tu clave.",
            "fr-FR": "Une voix anglaise gratuite, ou ElevenLabs et Cartesia avec ta clé.",
            "de-DE": "Gratis auf Englisch, oder ElevenLabs und Cartesia mit deinem Schlüssel.",
            "it-IT": "Una voce inglese gratis, o ElevenLabs e Cartesia con la tua chiave.",
            "pt-BR": "Uma voz grátis em inglês, ou ElevenLabs e Cartesia com sua chave.",
            "id-ID": "Suara Inggris gratis di komputermu, atau ElevenLabs dan Cartesia.",
            "ja-JP": "無料の英語音声か、自分のキーで ElevenLabs や Cartesia を使えます。",
            "ko-KR": "무료 영어 목소리, 또는 내 키로 ElevenLabs와 Cartesia를 써요.",
            "hi-IN": "मुफ़्त अंग्रेज़ी आवाज़, या अपनी कुंजी से ElevenLabs और Cartesia।",
          },
          scene: { kind: "icon", icon: "mic" },
        },
        {
          title: {
            "en-US": "Publish to YouTube", "es-ES": "Publica en YouTube", "fr-FR": "Publie sur YouTube", "de-DE": "Auf YouTube stellen",
            "it-IT": "Pubblica su YouTube", "pt-BR": "Publique no YouTube", "id-ID": "Terbitkan ke YouTube", "ja-JP": "YouTube に公開",
            "ko-KR": "YouTube에 게시", "hi-IN": "YouTube पर डालें",
          },
          desc: {
            "en-US": "Nyxs checks the file and only your click uploads it, private by default.",
            "es-ES": "Nyxs revisa el archivo y solo tu clic lo sube, en privado por defecto.",
            "fr-FR": "Nyxs vérifie le fichier ; seul ton clic l'envoie, en privé par défaut.",
            "de-DE": "Nyxs prüft die Datei; nur dein Klick lädt sie hoch, zuerst privat.",
            "it-IT": "Nyxs controlla il file e solo il tuo clic lo carica, privato di base.",
            "pt-BR": "O Nyxs confere o arquivo e só seu clique o envia, privado por padrão.",
            "id-ID": "Nyxs memeriksa file; hanya klikmu yang mengunggah, awalnya privat.",
            "ja-JP": "ファイルを確認し、クリックしたときだけ非公開でアップロードします。",
            "ko-KR": "파일을 확인하고, 클릭할 때만 비공개로 올려요.",
            "hi-IN": "Nyxs फ़ाइल जाँचता है; सिर्फ़ आपके क्लिक से, पहले निजी, अपलोड होती है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "search",
                label: {
                  "en-US": "Checking the file", "es-ES": "Revisa el archivo", "fr-FR": "Vérifie le fichier", "de-DE": "Prüft die Datei", "it-IT": "Controlla il file",
                  "pt-BR": "Confere o arquivo", "id-ID": "Memeriksa file", "ja-JP": "ファイルを確認中", "ko-KR": "파일 확인 중", "hi-IN": "फ़ाइल जाँच रहा है",
                },
              },
              {
                pose: "code",
                label: {
                  "en-US": "Uploading 64%", "es-ES": "Subiendo 64 %", "fr-FR": "Envoi 64 %", "de-DE": "Lädt hoch 64 %", "it-IT": "Carica 64%",
                  "pt-BR": "Enviando 64%", "id-ID": "Mengunggah 64%", "ja-JP": "アップロード 64%", "ko-KR": "업로드 64%", "hi-IN": "अपलोड 64%",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "It's on YouTube", "es-ES": "Está en YouTube", "fr-FR": "C'est sur YouTube", "de-DE": "Ist auf YouTube", "it-IT": "È su YouTube",
                  "pt-BR": "Está no YouTube", "id-ID": "Ada di YouTube", "ja-JP": "YouTube に公開", "ko-KR": "YouTube에 올림", "hi-IN": "YouTube पर है",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "More for your videos.", "es-ES": "Más para tus videos.", "fr-FR": "Encore plus pour tes vidéos.", "de-DE": "Mehr für deine Videos.", "it-IT": "Altro per i tuoi video.",
            "pt-BR": "Mais para seus vídeos.", "id-ID": "Lebih banyak untuk videomu.", "ja-JP": "動画づくりがさらに便利に。", "ko-KR": "영상을 위한 더 많은 기능.", "hi-IN": "आपके वीडियो के लिए और भी।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "new",
                text: {
                  "en-US": "The agent remembers your channel and its plan.",
                  "es-ES": "El agente recuerda tu canal y su plan.",
                  "fr-FR": "L'agent se souvient de ta chaîne et de son plan.",
                  "de-DE": "Der Agent merkt sich deinen Kanal und den Plan.",
                  "it-IT": "L'agente ricorda il tuo canale e il suo piano.",
                  "pt-BR": "O agente lembra do seu canal e do plano.",
                  "id-ID": "Agen mengingat kanalmu dan rencananya.",
                  "ja-JP": "チャンネルと公開計画を覚えています。",
                  "ko-KR": "에이전트가 채널과 계획을 기억해요.",
                  "hi-IN": "एजेंट आपका चैनल और योजना याद रखता है।",
                },
              },
              {
                tag: "improved",
                text: {
                  "en-US": "Renders draw with your graphics card when they can.",
                  "es-ES": "Los renders usan tu tarjeta gráfica si se puede.",
                  "fr-FR": "Les rendus utilisent ta carte graphique si possible.",
                  "de-DE": "Renders nutzen deine Grafikkarte, wenn es geht.",
                  "it-IT": "I render usano la scheda grafica quando si può.",
                  "pt-BR": "Os renders usam sua placa de vídeo se der.",
                  "id-ID": "Render memakai kartu grafismu bila bisa.",
                  "ja-JP": "レンダーは可能ならGPUで描画します。",
                  "ko-KR": "렌더링은 가능하면 그래픽 카드를 써요.",
                  "hi-IN": "रेंडर संभव हो तो ग्राफ़िक्स कार्ड से बनते हैं।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.73",
    date: "December 2, 2026",
    added: [
      "Use the model's whole context, in Claude Code's page in Settings: Claude's chats compact near the model's limit (1M tokens on the models that have it) instead of at the size Claude Code picks, about 370k on some accounts. It's off by default, since long chats use up more of your plan.",
    ],
    improved: [
      "The compaction animation shows at the bottom of the chat, and the finished divider stays at the point of the reply where Claude compacted.",
    ],
    fixed: [
      "The context ring and its panel show the same size and the same limit in each Claude chat, with the limit Claude really compacts at.",
      "In split view, the chat without focus shows its own measured context.",
      "The compaction clock keeps counting when you leave the session and come back.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Claude's whole context", "es-ES": "Todo el contexto", "fr-FR": "Tout le contexte", "de-DE": "Der ganze Kontext",
            "it-IT": "Tutto il contesto", "pt-BR": "Todo o contexto", "id-ID": "Seluruh konteks", "ja-JP": "コンテキストを全部",
            "ko-KR": "전체 컨텍스트 사용", "hi-IN": "पूरा संदर्भ",
          },
          desc: {
            "en-US": "A new setting lets Claude's chats reach the model's limit before they compact.",
            "es-ES": "Un ajuste nuevo deja que Claude llegue al límite del modelo antes de compactar.",
            "fr-FR": "Un nouveau réglage laisse Claude aller à la limite du modèle avant de compacter.",
            "de-DE": "Neue Option: Claude komprimiert erst kurz vor der Grenze des Modells.",
            "it-IT": "Una nuova opzione fa arrivare Claude al limite del modello prima di compattare.",
            "pt-BR": "Uma nova opção deixa o Claude ir até o limite do modelo antes de compactar.",
            "id-ID": "Setelan baru: Claude baru memadatkan chat saat mendekati batas model.",
            "ja-JP": "新しい設定で、Claude はモデルの上限近くまで圧縮しません。",
            "ko-KR": "새 설정을 켜면 Claude가 모델 한도 근처에서야 압축해요.",
            "hi-IN": "नई सेटिंग: Claude मॉडल की सीमा के पास ही चैट संक्षिप्त करता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "think",
                label: {
                  "en-US": "370k tokens…", "es-ES": "370k tokens…", "fr-FR": "370k tokens…", "de-DE": "370k Tokens…", "it-IT": "370k token…",
                  "pt-BR": "370k tokens…", "id-ID": "370k token…", "ja-JP": "370k トークン…", "ko-KR": "370k 토큰…", "hi-IN": "370k टोकन…",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Up to 1M", "es-ES": "Hasta 1M", "fr-FR": "Jusqu'à 1M", "de-DE": "Bis zu 1M", "it-IT": "Fino a 1M",
                  "pt-BR": "Até 1M", "id-ID": "Hingga 1M", "ja-JP": "最大 1M", "ko-KR": "최대 1M", "hi-IN": "1M तक",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "One context size", "es-ES": "Un mismo contexto", "fr-FR": "Un seul chiffre", "de-DE": "Eine Kontextgröße",
            "it-IT": "Un solo valore", "pt-BR": "Um só valor", "id-ID": "Satu angka konteks", "ja-JP": "同じ数字を表示",
            "ko-KR": "하나의 컨텍스트 값", "hi-IN": "एक ही आंकड़ा",
          },
          desc: {
            "en-US": "The context ring and its panel now match, with the limit Claude really uses.",
            "es-ES": "El anillo de contexto y su panel coinciden, con el límite real de Claude.",
            "fr-FR": "L'anneau de contexte et son panneau concordent, avec la vraie limite.",
            "de-DE": "Kontextring und Panel stimmen überein, mit Claudes echter Grenze.",
            "it-IT": "L'anello del contesto e il suo pannello coincidono, con il limite reale.",
            "pt-BR": "O anel de contexto e o painel coincidem, com o limite real do Claude.",
            "id-ID": "Cincin konteks dan panelnya kini sama, dengan batas Claude yang asli.",
            "ja-JP": "コンテキストの円とパネルの数字が、実際の上限で一致します。",
            "ko-KR": "컨텍스트 링과 패널이 실제 한도로 같은 값을 보여 줘요.",
            "hi-IN": "संदर्भ रिंग और पैनल अब असली सीमा के साथ एक जैसे हैं।",
          },
          scene: { kind: "icon", icon: "gauge" },
        },
        {
          title: {
            "en-US": "Compaction, in view", "es-ES": "Compactación a la vista", "fr-FR": "Compactage visible", "de-DE": "Komprimierung im Blick",
            "it-IT": "Compattazione visibile", "pt-BR": "Compactação à vista", "id-ID": "Pemadatan terlihat", "ja-JP": "圧縮が見やすく",
            "ko-KR": "잘 보이는 압축", "hi-IN": "संक्षेपण सामने",
          },
          desc: {
            "en-US": "Its animation is at the bottom of the chat, and its clock no longer restarts.",
            "es-ES": "La animación sale abajo del chat y el tiempo ya no se reinicia.",
            "fr-FR": "L'animation est en bas du chat et le chrono ne repart plus de zéro.",
            "de-DE": "Die Animation ist unten im Chat, und die Uhr startet nicht mehr neu.",
            "it-IT": "L'animazione è in fondo alla chat e il tempo non riparte più da zero.",
            "pt-BR": "A animação fica no fim do chat e o tempo não recomeça mais.",
            "id-ID": "Animasinya di bawah chat, dan waktunya tak lagi mulai dari nol.",
            "ja-JP": "アニメーションはチャットの一番下に。時間もリセットされません。",
            "ko-KR": "애니메이션이 채팅 맨 아래에 나오고 시간이 다시 시작되지 않아요.",
            "hi-IN": "एनिमेशन चैट में सबसे नीचे है, और समय फिर से शुरू नहीं होता।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "think",
                label: {
                  "en-US": "Compacting… 42s", "es-ES": "Compactando… 42s", "fr-FR": "Compactage… 42s", "de-DE": "Komprimiert… 42s", "it-IT": "Compatto… 42s",
                  "pt-BR": "Compactando… 42s", "id-ID": "Memadatkan… 42s", "ja-JP": "圧縮中… 42秒", "ko-KR": "압축 중… 42초", "hi-IN": "संक्षेपण… 42s",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Compacted", "es-ES": "Compactado", "fr-FR": "Compacté", "de-DE": "Komprimiert", "it-IT": "Compattato",
                  "pt-BR": "Compactado", "id-ID": "Dipadatkan", "ja-JP": "圧縮完了", "ko-KR": "압축 완료", "hi-IN": "संक्षिप्त हुआ",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.72",
    date: "December 1, 2026",
    added: [
      "The Agents card in the chat starts folded to one line: a square for each sub-agent that fills in as it finishes, how many are still at work, and their time and tokens together. Click it to see each one.",
      "Each sub-agent shows the tokens it has used, the same count Claude Code shows.",
    ],
    improved: [
      "Background sub-agents chime once, when the last one finishes, instead of after each one.",
      "The Ultracode label next to the model is now violet.",
      "Running sub-agents use the same dot spinner as the sessions in the sidebar.",
    ],
    fixed: [
      "Music keeps playing when a song's audio stops halfway: it picks up where it stopped, a song that won't open no longer hangs the player, and the player no longer vanishes after a few songs.",
      "A song cover that doesn't load shows the music note instead of a broken picture.",
      "A long question, like a Gmail send confirmation, scrolls inside its card so its choices stay on screen.",
      "In the Agents card, the stop button only shows on the row under the pointer.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Agents at a glance", "es-ES": "Agentes de un vistazo", "fr-FR": "Agents d'un coup d'œil", "de-DE": "Agenten auf einen Blick",
            "it-IT": "Agenti a colpo d'occhio", "pt-BR": "Agentes de relance", "id-ID": "Agen sekilas pandang", "ja-JP": "エージェントをひと目で",
            "ko-KR": "에이전트를 한눈에", "hi-IN": "एजेंट एक नज़र में",
          },
          desc: {
            "en-US": "A folded card with a square per agent that fills as it ends, plus time and tokens.",
            "es-ES": "Tarjeta plegada con un cuadro por agente que se llena al acabar, más tiempo y tokens.",
            "fr-FR": "Une carte repliée : un carré par agent qui se remplit à la fin, plus durée et tokens.",
            "de-DE": "Kompakte Karte: ein Quadrat pro Agent, gefüllt wenn fertig, mit Zeit und Tokens.",
            "it-IT": "Scheda chiusa con un quadrato per agente che si riempie alla fine, più tempo e token.",
            "pt-BR": "Cartão recolhido: um quadrado por agente que se enche ao terminar, com tempo e tokens.",
            "id-ID": "Kartu ringkas: satu kotak per agen yang terisi saat selesai, plus waktu dan token.",
            "ja-JP": "折りたたんだカードに、終わると塗られる四角と時間・トークンを表示。",
            "ko-KR": "접힌 카드에 에이전트마다 끝나면 채워지는 네모와 시간·토큰이 보여요.",
            "hi-IN": "सिमटा कार्ड: हर एजेंट का वर्ग जो पूरा होने पर भरता है, साथ में समय व टोकन।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "search",
                label: {
                  "en-US": "2 of 3 done", "es-ES": "2 de 3 listos", "fr-FR": "2 sur 3 finis", "de-DE": "2 von 3 fertig", "it-IT": "2 su 3 finiti",
                  "pt-BR": "2 de 3 prontos", "id-ID": "2 dari 3 selesai", "ja-JP": "3件中2件完了", "ko-KR": "3개 중 2개 완료", "hi-IN": "3 में से 2 पूरे",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "All 3 done", "es-ES": "Los 3 listos", "fr-FR": "Les 3 ont fini", "de-DE": "Alle 3 fertig", "it-IT": "Tutti e 3 finiti",
                  "pt-BR": "Os 3 prontos", "id-ID": "Ketiganya selesai", "ja-JP": "3件すべて完了", "ko-KR": "3개 모두 완료", "hi-IN": "तीनों पूरे",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "One chime at the end", "es-ES": "Un solo aviso al final", "fr-FR": "Un seul son à la fin", "de-DE": "Ein Ton am Ende",
            "it-IT": "Un solo suono alla fine", "pt-BR": "Um só aviso no fim", "id-ID": "Satu bunyi di akhir", "ja-JP": "通知は最後に一度",
            "ko-KR": "알림은 끝에 한 번", "hi-IN": "अंत में एक ही सूचना",
          },
          desc: {
            "en-US": "Background sub-agents no longer chime as each one ends: only when the last one does.",
            "es-ES": "Los subagentes en segundo plano ya no suenan uno a uno: solo cuando acaba el último.",
            "fr-FR": "Les sous-agents ne sonnent plus un par un : seulement quand le dernier a fini.",
            "de-DE": "Agenten im Hintergrund melden sich erst, wenn der letzte fertig ist.",
            "it-IT": "I sub-agenti in background non suonano più uno a uno: solo quando finisce l'ultimo.",
            "pt-BR": "Subagentes em segundo plano não tocam mais um a um: só quando o último termina.",
            "id-ID": "Subagen tak lagi berbunyi satu per satu, hanya saat yang terakhir selesai.",
            "ja-JP": "サブエージェントは一つずつ鳴らず、最後が終わった時だけ通知します。",
            "ko-KR": "서브에이전트는 하나씩 울리지 않고 마지막이 끝날 때만 알려요.",
            "hi-IN": "सब-एजेंट अब एक-एक कर नहीं बजते, सिर्फ़ आख़िरी के पूरा होने पर।",
          },
          scene: { kind: "icon", icon: "bell" },
        },
        {
          title: {
            "en-US": "Music keeps playing", "es-ES": "La música sigue sonando", "fr-FR": "La musique continue", "de-DE": "Musik spielt weiter",
            "it-IT": "La musica continua", "pt-BR": "A música continua", "id-ID": "Musik terus diputar", "ja-JP": "音楽が止まらない",
            "ko-KR": "음악이 계속 재생돼요", "hi-IN": "संगीत चलता रहता है",
          },
          desc: {
            "en-US": "A song that goes silent picks up where it stopped, and the player no longer vanishes.",
            "es-ES": "Una canción que se queda muda sigue donde paró, y el reproductor ya no desaparece.",
            "fr-FR": "Un titre qui se tait reprend là où il s'est arrêté, et le lecteur ne disparaît plus.",
            "de-DE": "Ein stummer Titel läuft dort weiter, wo er stoppte, und der Player bleibt da.",
            "it-IT": "Un brano muto riprende da dove si era fermato e il player non sparisce più.",
            "pt-BR": "Uma música que fica muda volta de onde parou, e o player não some mais.",
            "id-ID": "Lagu yang tiba-tiba diam lanjut dari titik berhenti, dan pemutar tak lagi hilang.",
            "ja-JP": "途中で無音になった曲は止まった所から再開し、プレーヤーも消えません。",
            "ko-KR": "소리가 끊긴 곡은 멈춘 곳부터 이어지고, 플레이어도 사라지지 않아요.",
            "hi-IN": "बीच में रुका गाना वहीं से चलता है, और प्लेयर अब गायब नहीं होता।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "sad",
                label: {
                  "en-US": "Silent at 1:31", "es-ES": "Sin sonido en 1:31", "fr-FR": "Muet à 1:31", "de-DE": "Stumm bei 1:31", "it-IT": "Muto a 1:31",
                  "pt-BR": "Mudo em 1:31", "id-ID": "Diam di 1:31", "ja-JP": "1:31 で無音", "ko-KR": "1:31에서 멈춤", "hi-IN": "1:31 पर चुप",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Back from 1:31", "es-ES": "Sigue desde 1:31", "fr-FR": "Reprend à 1:31", "de-DE": "Weiter ab 1:31", "it-IT": "Riprende da 1:31",
                  "pt-BR": "Volta de 1:31", "id-ID": "Lanjut dari 1:31", "ja-JP": "1:31 から再開", "ko-KR": "1:31부터 다시", "hi-IN": "1:31 से फिर चालू",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "2 more changes in this version.", "es-ES": "2 cambios más en esta versión.", "fr-FR": "2 autres changements dans cette version.",
            "de-DE": "2 weitere Änderungen in dieser Version.", "it-IT": "Altre 2 modifiche in questa versione.", "pt-BR": "Mais 2 mudanças nesta versão.",
            "id-ID": "2 perubahan lain di versi ini.", "ja-JP": "このバージョンのその他の変更は2つ。", "ko-KR": "이번 버전의 다른 변경 사항 2가지.", "hi-IN": "इस संस्करण में 2 और बदलाव।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "improved",
                text: {
                  "en-US": "The Ultracode label next to the model is now violet.",
                  "es-ES": "La etiqueta Ultracode junto al modelo ahora es violeta.",
                  "fr-FR": "L'étiquette Ultracode près du modèle est violette.",
                  "de-DE": "Das Ultracode-Label am Modell ist jetzt violett.",
                  "it-IT": "L'etichetta Ultracode accanto al modello è viola.",
                  "pt-BR": "O rótulo Ultracode ao lado do modelo agora é violeta.",
                  "id-ID": "Label Ultracode di samping model kini ungu.",
                  "ja-JP": "モデル横の Ultracode 表示が紫になりました。",
                  "ko-KR": "모델 옆 Ultracode 표시가 보라색이 됐어요.",
                  "hi-IN": "मॉडल के पास Ultracode लेबल अब बैंगनी है।",
                },
              },
              {
                tag: "fixed",
                text: {
                  "en-US": "Long questions scroll in their card; the choices stay in view.",
                  "es-ES": "Una pregunta larga se desplaza y sus opciones siguen a la vista.",
                  "fr-FR": "Une question longue défile ; ses choix restent visibles.",
                  "de-DE": "Lange Fragen scrollen, die Antworten bleiben sichtbar.",
                  "it-IT": "Le domande lunghe scorrono; le scelte restano visibili.",
                  "pt-BR": "Perguntas longas rolam no cartão e as opções ficam à vista.",
                  "id-ID": "Pertanyaan panjang bisa digulir; pilihannya tetap terlihat.",
                  "ja-JP": "長い質問はカード内でスクロールし、選択肢が見えたままに。",
                  "ko-KR": "긴 질문은 카드 안에서 스크롤되어 선택지가 계속 보여요.",
                  "hi-IN": "लंबे सवाल कार्ड में स्क्रॉल होते हैं, विकल्प दिखते रहते हैं।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.71",
    date: "November 30, 2026",
    added: [
      "Dictating draws a mound of dots that rises from the chat box with your voice, and each word lands in the text as it's recognized.",
      "Filevine is in the connector directory: connect it with the OAuth client Filevine gives you to work with your cases, contacts, documents and tasks.",
    ],
    improved: [
      "Gmail and Google Calendar only reach models that don't train on what they receive: API keys from Anthropic, OpenAI and similar providers, local models, and Claude Code on an API key or a Team or Enterprise plan. Other models don't get them and tell you why.",
    ],
    fixed: [
      "The music player skips a song it can't open instead of going silent, no longer bounces between two songs of a radio, and keeps showing the last song while the next one opens.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Dictation you can see", "es-ES": "Dictado que se ve", "fr-FR": "Une dictée visible", "de-DE": "Diktat zum Zusehen",
            "it-IT": "Dettatura visibile", "pt-BR": "Ditado que se vê", "id-ID": "Dikte yang terlihat", "ja-JP": "見える音声入力",
            "ko-KR": "눈에 보이는 받아쓰기", "hi-IN": "दिखने वाला डिक्टेशन",
          },
          desc: {
            "en-US": "While you dictate, dots rise from the chat box and each word lands in the text.",
            "es-ES": "Al dictar, suben puntos del cuadro de chat y cada palabra cae en el texto.",
            "fr-FR": "Pendant la dictée, des points montent de la zone de saisie et chaque mot s'y pose.",
            "de-DE": "Beim Diktieren steigen Punkte aus dem Eingabefeld, jedes Wort landet im Text.",
            "it-IT": "Mentre detti, salgono punti dalla casella e ogni parola arriva nel testo.",
            "pt-BR": "Ao ditar, pontos sobem da caixa de chat e cada palavra cai no texto.",
            "id-ID": "Saat mendikte, titik naik dari kotak obrolan dan tiap kata masuk ke teks.",
            "ja-JP": "音声入力中は入力欄から点が立ち上り、言葉が一つずつテキストに入ります。",
            "ko-KR": "받아쓰는 동안 입력창에서 점이 올라오고 단어가 하나씩 텍스트에 들어가요.",
            "hi-IN": "बोलते समय चैट बॉक्स से बिंदु उठते हैं और हर शब्द टेक्स्ट में आता है।",
          },
          scene: {
            kind: "reply",
            quote: {
              "en-US": "Should I fix the build?", "es-ES": "¿Arreglo el build?", "fr-FR": "Je corrige le build ?", "de-DE": "Soll ich den Build fixen?",
              "it-IT": "Sistemo la build?", "pt-BR": "Corrijo o build?", "id-ID": "Perlu kuperbaiki build-nya?", "ja-JP": "ビルドを直しますか？",
              "ko-KR": "빌드를 고칠까요?", "hi-IN": "क्या मैं बिल्ड ठीक करूँ?",
            },
            voice: true,
          },
        },
        {
          title: {
            "en-US": "Gmail stays private", "es-ES": "Gmail, en privado", "fr-FR": "Gmail reste privé", "de-DE": "Gmail bleibt privat",
            "it-IT": "Gmail resta privato", "pt-BR": "Gmail fica privado", "id-ID": "Gmail tetap privat", "ja-JP": "Gmail を守ります",
            "ko-KR": "Gmail은 안전하게", "hi-IN": "Gmail निजी रहता है",
          },
          desc: {
            "en-US": "Gmail and Calendar only go to models that don't train on what they read.",
            "es-ES": "Gmail y Calendar solo llegan a modelos que no entrenan con lo que leen.",
            "fr-FR": "Gmail et Agenda ne vont qu'aux modèles qui ne s'entraînent pas dessus.",
            "de-DE": "Gmail und Kalender gehen nur an Modelle, die damit nicht trainieren.",
            "it-IT": "Gmail e Calendar vanno solo a modelli che non si addestrano su ciò che leggono.",
            "pt-BR": "Gmail e Agenda só vão para modelos que não treinam com o que leem.",
            "id-ID": "Gmail dan Kalender hanya ke model yang tidak berlatih dari isinya.",
            "ja-JP": "Gmail とカレンダーは、読んだ内容で学習しないモデルにだけ渡します。",
            "ko-KR": "Gmail과 캘린더는 읽은 내용으로 학습하지 않는 모델에만 전달돼요.",
            "hi-IN": "Gmail और कैलेंडर सिर्फ़ उन मॉडलों को मिलते हैं जो उनसे नहीं सीखते।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "search",
                label: {
                  "en-US": "Checking the model", "es-ES": "Revisando el modelo", "fr-FR": "Vérifie le modèle", "de-DE": "Prüft das Modell", "it-IT": "Controlla il modello",
                  "pt-BR": "Checando o modelo", "id-ID": "Memeriksa model", "ja-JP": "モデルを確認中", "ko-KR": "모델 확인 중", "hi-IN": "मॉडल जाँच रहा है",
                },
              },
              {
                pose: "shy",
                label: {
                  "en-US": "Gmail kept private", "es-ES": "Gmail protegido", "fr-FR": "Gmail protégé", "de-DE": "Gmail geschützt", "it-IT": "Gmail protetto",
                  "pt-BR": "Gmail protegido", "id-ID": "Gmail terlindungi", "ja-JP": "Gmail を保護", "ko-KR": "Gmail 보호됨", "hi-IN": "Gmail सुरक्षित",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Filevine connector", "es-ES": "Conector de Filevine", "fr-FR": "Connecteur Filevine", "de-DE": "Filevine-Connector",
            "it-IT": "Connettore Filevine", "pt-BR": "Conector do Filevine", "id-ID": "Konektor Filevine", "ja-JP": "Filevine コネクター",
            "ko-KR": "Filevine 커넥터", "hi-IN": "Filevine कनेक्टर",
          },
          desc: {
            "en-US": "Connect Filevine to work with your cases, contacts, documents and tasks.",
            "es-ES": "Conecta Filevine para trabajar con tus casos, contactos, documentos y tareas.",
            "fr-FR": "Connectez Filevine pour gérer dossiers, contacts, documents et tâches.",
            "de-DE": "Verbinde Filevine für Fälle, Kontakte, Dokumente und Aufgaben.",
            "it-IT": "Collega Filevine per lavorare su casi, contatti, documenti e attività.",
            "pt-BR": "Conecte o Filevine para trabalhar com casos, contatos, documentos e tarefas.",
            "id-ID": "Hubungkan Filevine untuk kasus, kontak, dokumen, dan tugas Anda.",
            "ja-JP": "Filevine を接続して、案件・連絡先・書類・タスクを扱えます。",
            "ko-KR": "Filevine을 연결해 사건, 연락처, 문서, 할 일을 다룰 수 있어요.",
            "hi-IN": "Filevine जोड़ें और अपने केस, संपर्क, दस्तावेज़ व काम संभालें।",
          },
          scene: { kind: "icon", icon: "folder" },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "1 more change in this version.", "es-ES": "1 cambio más en esta versión.", "fr-FR": "1 autre changement dans cette version.",
            "de-DE": "1 weitere Änderung in dieser Version.", "it-IT": "Un'altra modifica in questa versione.", "pt-BR": "Mais 1 mudança nesta versão.",
            "id-ID": "1 perubahan lain di versi ini.", "ja-JP": "このバージョンのその他の変更は1つ。", "ko-KR": "이번 버전의 다른 변경 사항 1가지.", "hi-IN": "इस संस्करण में 1 और बदलाव।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "fixed",
                text: {
                  "en-US": "Music skips a song it can't open instead of going silent.",
                  "es-ES": "La música salta la canción que no abre en vez de callarse.",
                  "fr-FR": "La musique passe un titre illisible au lieu de se taire.",
                  "de-DE": "Musik überspringt defekte Titel, statt zu verstummen.",
                  "it-IT": "La musica salta il brano che non si apre invece di fermarsi.",
                  "pt-BR": "A música pula a faixa que não abre em vez de ficar muda.",
                  "id-ID": "Musik melewati lagu yang tak bisa dibuka, tak lagi diam.",
                  "ja-JP": "開けない曲は止まらずに飛ばして再生を続けます。",
                  "ko-KR": "열리지 않는 곡은 멈추지 않고 건너뛰어요.",
                  "hi-IN": "जो गाना न खुले, संगीत उसे छोड़कर आगे बढ़ता है।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.70",
    date: "November 30, 2026",
    improved: [
      "When a turn ends, the agent's last message stays in the chat and says what it did and what is left; the turn's card above the chat box only sums it up.",
      "Agents can rename the session they're in when you ask, without asking you for its id.",
      "Every project in the session list shows the Organize recents button when you hover it, not only the first one.",
      "Settings › Privacy says a project is indexed only once its semantic index exists, shows a pass in progress, and offers Retry when one fails.",
      "What's new shows every version in your language, with dates written the way your language writes them.",
    ],
    fixed: [
      "A recap you close no longer comes back after restarting or reloading Nyxs, and none shows next to a turn's own card.",
      "Semantic search indexes projects again, on the Nyxs service's new embeddings model.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Replies keep the details", "es-ES": "Respuestas con detalle", "fr-FR": "Des réponses détaillées", "de-DE": "Antworten mit Details",
            "it-IT": "Risposte con i dettagli", "pt-BR": "Respostas com detalhes", "id-ID": "Balasan tetap rinci", "ja-JP": "返信に詳細が残ります",
            "ko-KR": "답변에 내용이 남아요", "hi-IN": "जवाब में पूरा ब्योरा",
          },
          desc: {
            "en-US": "When a turn ends, the agent tells you what it did; the card just sums it up.",
            "es-ES": "Al terminar un turno, el agente cuenta lo que hizo; la tarjeta solo lo resume.",
            "fr-FR": "À la fin d'un tour, l'agent dit ce qu'il a fait ; la carte le résume.",
            "de-DE": "Der Agent schreibt am Ende, was er getan hat; die Karte fasst es nur zusammen.",
            "it-IT": "A fine turno l'agente dice cosa ha fatto; la scheda lo riassume soltanto.",
            "pt-BR": "Ao fim do turno, o agente conta o que fez; o cartão só resume.",
            "id-ID": "Di akhir giliran, agen menjelaskan yang dikerjakan; kartu hanya meringkas.",
            "ja-JP": "ターンの終わりにエージェントが何をしたかを書き、カードは要約だけを表示します。",
            "ko-KR": "턴이 끝나면 에이전트가 한 일을 알려 주고, 카드는 요약만 보여요.",
            "hi-IN": "टर्न के अंत में एजेंट बताता है क्या किया; कार्ड सिर्फ़ सार दिखाता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "code",
                label: {
                  "en-US": "Editing App.tsx", "es-ES": "Editando App.tsx", "fr-FR": "Modifie App.tsx", "de-DE": "Bearbeitet App.tsx", "it-IT": "Modifica App.tsx",
                  "pt-BR": "Editando App.tsx", "id-ID": "Mengedit App.tsx", "ja-JP": "App.tsx を編集中", "ko-KR": "App.tsx 편집 중", "hi-IN": "App.tsx बदल रहा है",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Turn finished", "es-ES": "Turno terminado", "fr-FR": "Tour terminé", "de-DE": "Zug beendet", "it-IT": "Turno terminato",
                  "pt-BR": "Turno concluído", "id-ID": "Giliran selesai", "ja-JP": "ターン完了", "ko-KR": "턴 완료", "hi-IN": "टर्न पूरा हुआ",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Rename this session", "es-ES": "Renombra esta sesión", "fr-FR": "Renommer la session", "de-DE": "Sitzung umbenennen",
            "it-IT": "Rinomina la sessione", "pt-BR": "Renomeie a sessão", "id-ID": "Ganti nama sesi ini", "ja-JP": "セッション名を変更",
            "ko-KR": "이 세션 이름 바꾸기", "hi-IN": "सत्र का नाम बदलें",
          },
          desc: {
            "en-US": "Ask the agent to rename the session it's in: it no longer asks you for its id.",
            "es-ES": "Pide al agente que renombre la sesión en la que está: ya no te pide su id.",
            "fr-FR": "Demandez à l'agent de renommer sa session : il ne vous demande plus son id.",
            "de-DE": "Bitte den Agenten, seine Sitzung umzubenennen: Er fragt nicht mehr nach der ID.",
            "it-IT": "Chiedi all'agente di rinominare la sua sessione: non ti chiede più l'id.",
            "pt-BR": "Peça ao agente para renomear a sessão dele: ele não pede mais o id.",
            "id-ID": "Minta agen mengganti nama sesinya: ia tak lagi menanyakan id-nya.",
            "ja-JP": "エージェントに今のセッション名の変更を頼めます。IDを聞かれることはもうありません。",
            "ko-KR": "에이전트에게 지금 세션의 이름을 바꿔 달라고 하세요. 더 이상 ID를 묻지 않아요.",
            "hi-IN": "एजेंट से उसके सत्र का नाम बदलने को कहें: अब वह आईडी नहीं पूछता।",
          },
          scene: {
            kind: "reactions",
            steps: [
              {
                pose: "celebrate",
                text: {
                  "en-US": "rename this session", "es-ES": "renombra esta sesión", "fr-FR": "renomme cette session", "de-DE": "benenne die sitzung um",
                  "it-IT": "rinomina la sessione", "pt-BR": "renomeie esta sessão", "id-ID": "ganti nama sesi ini", "ja-JP": "このセッション名を変えて",
                  "ko-KR": "이 세션 이름 바꿔 줘", "hi-IN": "इस सत्र का नाम बदलो",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Organize any project", "es-ES": "Organiza cada proyecto", "fr-FR": "Organisez chaque projet", "de-DE": "Jedes Projekt ordnen",
            "it-IT": "Organizza ogni progetto", "pt-BR": "Organize cada projeto", "id-ID": "Atur setiap proyek", "ja-JP": "どのプロジェクトでも整理",
            "ko-KR": "프로젝트마다 정리", "hi-IN": "हर प्रोजेक्ट पर फ़िल्टर",
          },
          desc: {
            "en-US": "Every project in the session list has the Organize recents button on hover.",
            "es-ES": "Cada proyecto de la lista muestra el botón Organizar recientes al pasar el ratón.",
            "fr-FR": "Chaque projet de la liste affiche le bouton Organiser les récents au survol.",
            "de-DE": "Jedes Projekt in der Liste zeigt beim Überfahren den Ordnen-Knopf.",
            "it-IT": "Ogni progetto dell'elenco mostra il pulsante Organizza recenti al passaggio.",
            "pt-BR": "Cada projeto da lista mostra o botão Organizar recentes ao passar o mouse.",
            "id-ID": "Setiap proyek di daftar menampilkan tombol Atur terbaru saat disorot.",
            "ja-JP": "一覧の各プロジェクトにマウスを重ねると「最近の項目を整理」が表示されます。",
            "ko-KR": "목록의 모든 프로젝트에 마우스를 올리면 최근 항목 정리 버튼이 보여요.",
            "hi-IN": "सूची के हर प्रोजेक्ट पर माउस ले जाने से व्यवस्थित करने का बटन दिखता है।",
          },
          scene: { kind: "icon", icon: "folder" },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "2 more changes in this version.", "es-ES": "2 cambios más en esta versión.", "fr-FR": "2 autres changements dans cette version.",
            "de-DE": "2 weitere Änderungen in dieser Version.", "it-IT": "Altre 2 modifiche in questa versione.", "pt-BR": "Mais 2 mudanças nesta versão.",
            "id-ID": "2 perubahan lain di versi ini.", "ja-JP": "このバージョンのその他の変更は2つ。", "ko-KR": "이번 버전의 다른 변경 사항 2가지.", "hi-IN": "इस संस्करण में 2 और बदलाव।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "fixed",
                text: {
                  "en-US": "A recap you close stays closed, even after a restart.",
                  "es-ES": "Un resumen que cierras ya no vuelve, ni al reiniciar.",
                  "fr-FR": "Un résumé fermé ne revient plus, même après redémarrage.",
                  "de-DE": "Geschlossene Zusammenfassung bleibt zu.",
                  "it-IT": "Un riepilogo chiuso non torna più, neanche al riavvio.",
                  "pt-BR": "Um resumo fechado não volta, nem ao reiniciar.",
                  "id-ID": "Ringkasan yang ditutup tak muncul lagi setelah restart.",
                  "ja-JP": "閉じた要約は、再起動後も再表示されません。",
                  "ko-KR": "닫은 요약은 다시 시작해도 다시 나오지 않아요.",
                  "hi-IN": "बंद किया सारांश दोबारा नहीं आता, रीस्टार्ट पर भी।",
                },
              },
              {
                tag: "improved",
                text: {
                  "en-US": "Privacy settings show whether a project is really indexed.",
                  "es-ES": "Privacidad muestra si un proyecto está indexado de verdad.",
                  "fr-FR": "Confidentialité indique si un projet est vraiment indexé.",
                  "de-DE": "Datenschutz zeigt, ob ein Projekt wirklich indexiert ist.",
                  "it-IT": "Privacy mostra se un progetto è davvero indicizzato.",
                  "pt-BR": "Privacidade mostra se um projeto está mesmo indexado.",
                  "id-ID": "Privasi menunjukkan apakah proyek benar-benar terindeks.",
                  "ja-JP": "プライバシー設定で本当にインデックス済みか分かります。",
                  "ko-KR": "개인정보 설정에서 실제 색인 여부를 보여요.",
                  "hi-IN": "प्राइवेसी में दिखता है कि प्रोजेक्ट सच में इंडेक्स हुआ।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.69",
    date: "November 30, 2026",
    added: [
      "A Sessions page, opened from View all in the session list's organize menu: active and archived sessions in two tabs, with a search, New session, and each one's project and last activity. A row's menu marks it unread, renames, forks, archives or deletes it.",
    ],
    improved: [
      "The tasks an agent proposes show in the turn's card above the chat box, with New session and Do it here, instead of between the reply's texts.",
      "Do it here shows a short line in the chat, while the agent still gets the whole task.",
      "Closing the turn's card also takes its summary off the session's row in the sidebar.",
      "Gmail's and Google Calendar's confirmations come in your language.",
    ],
    fixed: [
      "A command that contained Nyxs' own step markers no longer spills into the reply as text.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "All your sessions", "es-ES": "Todas tus sesiones", "fr-FR": "Toutes vos sessions", "de-DE": "Alle Sitzungen",
            "it-IT": "Tutte le sessioni", "pt-BR": "Todas as sessões", "id-ID": "Semua sesi Anda", "ja-JP": "すべてのセッション",
            "ko-KR": "모든 세션", "hi-IN": "आपके सभी सत्र",
          },
          desc: {
            "en-US": "View all opens a page with active and archived sessions, a search and New session.",
            "es-ES": "«Ver todo» abre una página con sesiones activas y archivadas, buscador y nueva sesión.",
            "fr-FR": "Tout voir ouvre une page : sessions actives et archivées, recherche, nouvelle session.",
            "de-DE": "„Alle anzeigen“ öffnet aktive und archivierte Sitzungen mit Suche.",
            "it-IT": "Vedi tutto apre una pagina con sessioni attive e archiviate e una ricerca.",
            "pt-BR": "Ver tudo abre uma página com sessões ativas e arquivadas, busca e nova sessão.",
            "id-ID": "Lihat semua membuka halaman sesi aktif dan diarsipkan, dengan pencarian.",
            "ja-JP": "「すべて表示」で、アクティブとアーカイブ済みのセッションを検索付きで一覧できます。",
            "ko-KR": "모두 보기를 누르면 활성·보관 세션을 검색과 함께 볼 수 있어요.",
            "hi-IN": "सब देखें से सक्रिय और संग्रहीत सत्र, खोज के साथ एक पेज पर।",
          },
          scene: { kind: "icon", icon: "layers" },
        },
        {
          title: {
            "en-US": "One card per turn", "es-ES": "Una tarjeta por turno", "fr-FR": "Une carte par tour", "de-DE": "Eine Karte pro Antwort",
            "it-IT": "Una scheda per turno", "pt-BR": "Um cartão por turno", "id-ID": "Satu kartu per giliran", "ja-JP": "ターンごとに1枚",
            "ko-KR": "턴마다 카드 하나", "hi-IN": "हर टर्न का एक कार्ड",
          },
          desc: {
            "en-US": "The summary and the tasks an agent proposes share one card above the chat box.",
            "es-ES": "Resumen y tareas propuestas, juntos en una tarjeta encima del chat.",
            "fr-FR": "Le résumé et les tâches proposées partagent une carte au-dessus de la saisie.",
            "de-DE": "Zusammenfassung und Vorschläge stehen in einer Karte über der Eingabe.",
            "it-IT": "Riepilogo e attività proposte in una scheda sopra la casella di testo.",
            "pt-BR": "O resumo e as tarefas propostas ficam num cartão acima da caixa de texto.",
            "id-ID": "Ringkasan dan tugas yang diusulkan ada di satu kartu di atas kotak pesan.",
            "ja-JP": "要約と提案されたタスクを、入力欄の上の1枚のカードにまとめます。",
            "ko-KR": "요약과 제안된 작업이 입력창 위 카드 하나에 모여요.",
            "hi-IN": "सारांश और सुझाए गए काम संदेश बॉक्स के ऊपर एक कार्ड में।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "code",
                label: {
                  "en-US": "Proposing a task", "es-ES": "Propone una tarea", "fr-FR": "Propose une tâche", "de-DE": "Schlägt Aufgabe vor", "it-IT": "Propone un'attività",
                  "pt-BR": "Propõe uma tarefa", "id-ID": "Mengusulkan tugas", "ja-JP": "タスクを提案中", "ko-KR": "작업 제안 중", "hi-IN": "काम सुझा रहा है",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Turn finished", "es-ES": "Turno terminado", "fr-FR": "Tour terminé", "de-DE": "Zug beendet", "it-IT": "Turno terminato",
                  "pt-BR": "Turno concluído", "id-ID": "Giliran selesai", "ja-JP": "ターン完了", "ko-KR": "턴 완료", "hi-IN": "टर्न पूरा हुआ",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "2 more changes in this version.", "es-ES": "2 cambios más en esta versión.", "fr-FR": "2 autres changements dans cette version.",
            "de-DE": "2 weitere Änderungen in dieser Version.", "it-IT": "Altre 2 modifiche in questa versione.", "pt-BR": "Mais 2 mudanças nesta versão.",
            "id-ID": "2 perubahan lain di versi ini.", "ja-JP": "このバージョンのその他の変更は2つ。", "ko-KR": "이번 버전의 다른 변경 사항 2가지.", "hi-IN": "इस संस्करण में 2 और बदलाव।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "improved",
                text: {
                  "en-US": "Gmail and Calendar ask for confirmation in your language.",
                  "es-ES": "Gmail y Calendar piden confirmación en tu idioma.",
                  "fr-FR": "Gmail et Agenda demandent confirmation dans votre langue.",
                  "de-DE": "Gmail und Kalender fragen in deiner Sprache nach.",
                  "it-IT": "Gmail e Calendar chiedono conferma nella tua lingua.",
                  "pt-BR": "Gmail e Agenda pedem confirmação no seu idioma.",
                  "id-ID": "Gmail dan Kalender meminta konfirmasi dalam bahasa Anda.",
                  "ja-JP": "Gmail とカレンダーの確認があなたの言語で表示されます。",
                  "ko-KR": "Gmail과 캘린더가 내 언어로 확인을 요청해요.",
                  "hi-IN": "Gmail और Calendar आपकी भाषा में पुष्टि माँगते हैं।",
                },
              },
              {
                tag: "improved",
                text: {
                  "en-US": "Do it here shows a short line, not the whole task.",
                  "es-ES": "«Hazlo aquí» muestra una línea corta, no el encargo entero.",
                  "fr-FR": "Fais-le ici affiche une ligne courte, pas toute la tâche.",
                  "de-DE": "„Hier erledigen“ zeigt eine kurze Zeile statt der Aufgabe.",
                  "it-IT": "Fallo qui mostra una riga breve, non tutta l'attività.",
                  "pt-BR": "Faça aqui mostra uma linha curta, não a tarefa inteira.",
                  "id-ID": "Kerjakan di sini menampilkan baris singkat, bukan seluruh tugas.",
                  "ja-JP": "「ここで実行」は短い1行だけを表示します。",
                  "ko-KR": "여기서 하기는 작업 전체 대신 짧은 한 줄만 보여요.",
                  "hi-IN": "यहीं करें अब पूरा काम नहीं, छोटी लाइन दिखाता है।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.68",
    date: "November 29, 2026",
    added: [
      "Claude Code's Ultracode can be turned on in the model menu, so the agent splits big tasks among several coordinated agents.",
      "YouTube Music plays without signing in to a Google account, and it's on from the start.",
      "Background subagents show in an Agents card in the chat, with what each one is doing, how long it has run and a button to stop it.",
      "The sessions an agent creates share one New sessions card, each marked Working, Waiting for you or Done.",
    ],
    improved: [
      "The turn's summary shows above the chat box, with a button to close it, instead of inside the reply.",
      "An automatic compaction shows the same animation as /compact while it runs.",
      "The session list is organized as in Claude's desktop app: a filter button in the project's row opens Group by, Sort by, Show, New section and View all, in your language.",
      "Menus over a custom theme are almost solid, so the text behind them no longer shows through.",
    ],
    fixed: [
      "A session whose subagents keep working in the background no longer shows \"Working…\": the sidebar says how many are in the background.",
      "The context bar of a finished compaction no longer replays every time you open the session.",
      "The music player no longer takes the keyboard away from the chat when it starts.",
      "Commands like /commit no longer make the agent switch to English: it replies in the language of the conversation.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Agents in the background", "es-ES": "Agentes en segundo plano", "fr-FR": "Agents en arrière-plan", "de-DE": "Agenten im Hintergrund",
            "it-IT": "Agenti in background", "pt-BR": "Agentes em segundo plano", "id-ID": "Agen di latar belakang", "ja-JP": "裏で動くエージェント",
            "ko-KR": "백그라운드 에이전트", "hi-IN": "बैकग्राउंड में एजेंट",
          },
          desc: {
            "en-US": "The turn ends and they keep working: a card shows what each one is doing.",
            "es-ES": "El turno acaba y siguen trabajando: una tarjeta muestra qué hace cada uno.",
            "fr-FR": "Le tour se termine et ils continuent : une carte montre ce que fait chacun.",
            "de-DE": "Die Antwort endet, sie arbeiten weiter: Eine Karte zeigt, was jeder tut.",
            "it-IT": "Il turno finisce e loro continuano: una scheda mostra cosa fa ognuno.",
            "pt-BR": "O turno termina e eles continuam: um cartão mostra o que cada um faz.",
            "id-ID": "Giliran selesai, mereka tetap bekerja: kartu menampilkan tugas masing-masing.",
            "ja-JP": "ターンが終わっても作業は続き、カードで各エージェントの様子がわかります。",
            "ko-KR": "턴이 끝나도 계속 일하고, 카드에서 각자 하는 일을 볼 수 있어요.",
            "hi-IN": "टर्न खत्म होने पर भी वे काम करते हैं: कार्ड हर एक का काम दिखाता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "code",
                label: {
                  "en-US": "Launching agents", "es-ES": "Lanzando agentes", "fr-FR": "Lance des agents", "de-DE": "Startet Agenten", "it-IT": "Avvio agenti",
                  "pt-BR": "Lançando agentes", "id-ID": "Meluncurkan agen", "ja-JP": "エージェント起動中", "ko-KR": "에이전트 실행 중", "hi-IN": "एजेंट शुरू हो रहे",
                },
              },
              {
                pose: "rest",
                label: {
                  "en-US": "2 in background", "es-ES": "2 en segundo plano", "fr-FR": "2 en arrière-plan", "de-DE": "2 im Hintergrund", "it-IT": "2 in background",
                  "pt-BR": "2 em segundo plano", "id-ID": "2 di latar belakang", "ja-JP": "裏で 2 件", "ko-KR": "백그라운드 2개", "hi-IN": "2 बैकग्राउंड में",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Agents done", "es-ES": "Agentes listos", "fr-FR": "Agents terminés", "de-DE": "Agenten fertig", "it-IT": "Agenti finiti",
                  "pt-BR": "Agentes prontos", "id-ID": "Agen selesai", "ja-JP": "エージェント完了", "ko-KR": "에이전트 완료", "hi-IN": "एजेंट पूरे",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Ultracode", "es-ES": "Ultracode", "fr-FR": "Ultracode", "de-DE": "Ultracode", "it-IT": "Ultracode",
            "pt-BR": "Ultracode", "id-ID": "Ultracode", "ja-JP": "Ultracode", "ko-KR": "Ultracode", "hi-IN": "Ultracode",
          },
          desc: {
            "en-US": "Turn it on in the model menu and the agent splits big tasks among several agents.",
            "es-ES": "Actívalo en el menú del modelo y el agente reparte las tareas grandes entre varios.",
            "fr-FR": "Activez-le dans le menu du modèle : l'agent répartit les grosses tâches.",
            "de-DE": "Im Modellmenü aktivieren: Große Aufgaben gehen an mehrere Agenten.",
            "it-IT": "Attivalo nel menu del modello: l'agente divide i compiti grandi tra più agenti.",
            "pt-BR": "Ative no menu do modelo e o agente divide tarefas grandes entre vários.",
            "id-ID": "Aktifkan di menu model, agen membagi tugas besar ke beberapa agen.",
            "ja-JP": "モデルメニューでオンにすると、大きな作業を複数のエージェントで分担します。",
            "ko-KR": "모델 메뉴에서 켜면 큰 작업을 여러 에이전트가 나눠서 해요.",
            "hi-IN": "मॉडल मेनू में चालू करें, एजेंट बड़े काम कई एजेंटों में बाँटता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "think",
                label: {
                  "en-US": "Ultracode on", "es-ES": "Ultracode activo", "fr-FR": "Ultracode activé", "de-DE": "Ultracode an", "it-IT": "Ultracode attivo",
                  "pt-BR": "Ultracode ativo", "id-ID": "Ultracode aktif", "ja-JP": "Ultracode オン", "ko-KR": "Ultracode 켜짐", "hi-IN": "Ultracode चालू",
                },
              },
              {
                pose: "code",
                label: {
                  "en-US": "Splitting the work", "es-ES": "Reparte el trabajo", "fr-FR": "Répartit le travail", "de-DE": "Verteilt die Arbeit", "it-IT": "Divide il lavoro",
                  "pt-BR": "Dividindo o trabalho", "id-ID": "Membagi pekerjaan", "ja-JP": "作業を分担中", "ko-KR": "작업 나누는 중", "hi-IN": "काम बाँट रहा है",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Music without an account", "es-ES": "Música sin cuenta", "fr-FR": "Musique sans compte", "de-DE": "Musik ohne Konto",
            "it-IT": "Musica senza account", "pt-BR": "Música sem conta", "id-ID": "Musik tanpa akun", "ja-JP": "アカウントなしで音楽",
            "ko-KR": "계정 없이 음악", "hi-IN": "बिना अकाउंट के संगीत",
          },
          desc: {
            "en-US": "YouTube Music plays without signing in, and it's on from the start.",
            "es-ES": "YouTube Music suena sin iniciar sesión y viene activado de serie.",
            "fr-FR": "YouTube Music fonctionne sans connexion et est activé dès le départ.",
            "de-DE": "YouTube Music läuft ohne Anmeldung und ist von Anfang an aktiv.",
            "it-IT": "YouTube Music funziona senza accesso ed è attivo da subito.",
            "pt-BR": "O YouTube Music toca sem login e já vem ativado.",
            "id-ID": "YouTube Music diputar tanpa masuk akun dan langsung aktif.",
            "ja-JP": "YouTube Music がログインなしで再生でき、最初から有効です。",
            "ko-KR": "YouTube Music을 로그인 없이 듣고, 처음부터 켜져 있어요.",
            "hi-IN": "YouTube Music बिना साइन-इन के चलता है और शुरू से चालू है।",
          },
          scene: {
            kind: "reactions",
            steps: [
              {
                pose: "celebrate",
                text: {
                  "en-US": "play some lo-fi", "es-ES": "pon algo de lo-fi", "fr-FR": "mets du lo-fi", "de-DE": "spiel etwas lo-fi", "it-IT": "metti un po' di lo-fi",
                  "pt-BR": "toca um lo-fi", "id-ID": "putar lagu lo-fi", "ja-JP": "lo-fi をかけて", "ko-KR": "로파이 틀어줘", "hi-IN": "कुछ lo-fi चलाओ",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "2 more changes in this version.", "es-ES": "2 cambios más en esta versión.", "fr-FR": "2 autres changements dans cette version.",
            "de-DE": "2 weitere Änderungen in dieser Version.", "it-IT": "Altre 2 modifiche in questa versione.", "pt-BR": "Mais 2 mudanças nesta versão.",
            "id-ID": "2 perubahan lain di versi ini.", "ja-JP": "このバージョンのその他の変更は2つ。", "ko-KR": "이번 버전의 다른 변경 사항 2가지.", "hi-IN": "इस संस्करण में 2 और बदलाव।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "new",
                text: {
                  "en-US": "New sessions share one card: working, waiting for you or done.",
                  "es-ES": "Sesiones nuevas en una tarjeta: trabajando, te espera o hecha.",
                  "fr-FR": "Nouvelles sessions sur une carte : en cours, en attente, finie.",
                  "de-DE": "Neue Sitzungen auf einer Karte: arbeitet, wartet oder fertig.",
                  "it-IT": "Nuove sessioni in una scheda: al lavoro, in attesa o fatte.",
                  "pt-BR": "Sessões novas num cartão: ativa, aguardando ou pronta.",
                  "id-ID": "Sesi baru dalam satu kartu: bekerja, menunggu, atau selesai.",
                  "ja-JP": "新しいセッションを1枚のカードで: 作業中・あなた待ち・完了。",
                  "ko-KR": "새 세션을 한 카드에서: 작업 중, 응답 대기, 완료.",
                  "hi-IN": "नए सत्र एक कार्ड में: काम जारी, इंतज़ार या पूरा।",
                },
              },
              {
                tag: "improved",
                text: {
                  "en-US": "The turn summary sits above the chat box, with an X.",
                  "es-ES": "El resumen del turno va sobre el cuadro de escribir, con una X.",
                  "fr-FR": "Le résumé du tour s'affiche au-dessus de la saisie, avec un X.",
                  "de-DE": "Die Zusammenfassung steht über dem Eingabefeld, mit einem X.",
                  "it-IT": "Il riepilogo del turno sta sopra la casella di testo, con una X.",
                  "pt-BR": "O resumo do turno fica acima da caixa de texto, com um X.",
                  "id-ID": "Ringkasan giliran ada di atas kotak pesan, dengan tombol X.",
                  "ja-JP": "ターンの要約は入力欄の上に表示され、X で閉じられます。",
                  "ko-KR": "턴 요약이 입력창 위에 나오고 X로 닫을 수 있어요.",
                  "hi-IN": "टर्न का सारांश संदेश बॉक्स के ऊपर, X से बंद करें।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.67",
    date: "November 29, 2026",
    improved: [
      "Local MCP servers in Plugins › Your plugins can stop after 10, 30 or 60 minutes unused, from their menu, and their row says when they're resting.",
    ],
    fixed: [
      "A long reply no longer stays on \"Working…\" after the agent has finished.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Turns end cleanly", "es-ES": "Los turnos acaban bien", "fr-FR": "Les tours finissent bien", "de-DE": "Antworten enden sauber",
            "it-IT": "I turni finiscono bene", "pt-BR": "Turnos terminam certo", "id-ID": "Giliran selesai rapi", "ja-JP": "ターンがきちんと終わる",
            "ko-KR": "턴이 제대로 끝나요", "hi-IN": "टर्न ठीक से खत्म होते हैं",
          },
          desc: {
            "en-US": "A long reply no longer stays on \"Working…\" after the agent has finished.",
            "es-ES": "Una respuesta larga ya no se queda en «Trabajando…» cuando el agente ha terminado.",
            "fr-FR": "Une longue réponse ne reste plus « en cours » quand l'agent a fini.",
            "de-DE": "Lange Antworten bleiben nicht mehr auf „Arbeitet…“, wenn der Agent fertig ist.",
            "it-IT": "Una risposta lunga non resta più su «Al lavoro…» quando l'agente ha finito.",
            "pt-BR": "Uma resposta longa não fica mais em “Trabalhando…” quando o agente termina.",
            "id-ID": "Balasan panjang tak lagi tertahan di “Bekerja…” setelah agen selesai.",
            "ja-JP": "長い返信でも、終わったあとに「作業中…」のまま残りません。",
            "ko-KR": "긴 답변도 에이전트가 끝나면 '작업 중…'에 머물지 않아요.",
            "hi-IN": "लंबा जवाब अब काम पूरा होने के बाद “काम जारी…” पर नहीं अटकता।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "code",
                label: {
                  "en-US": "Working…", "es-ES": "Trabajando…", "fr-FR": "En cours…", "de-DE": "Arbeitet…", "it-IT": "Al lavoro…",
                  "pt-BR": "Trabalhando…", "id-ID": "Bekerja…", "ja-JP": "作業中…", "ko-KR": "작업 중…", "hi-IN": "काम जारी…",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Done", "es-ES": "Listo", "fr-FR": "Terminé", "de-DE": "Fertig", "it-IT": "Fatto",
                  "pt-BR": "Pronto", "id-ID": "Selesai", "ja-JP": "完了", "ko-KR": "완료", "hi-IN": "हो गया",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "1 more change in this version.", "es-ES": "1 cambio más en esta versión.", "fr-FR": "Un autre changement dans cette version.",
            "de-DE": "Eine weitere Änderung in dieser Version.", "it-IT": "Un'altra modifica in questa versione.", "pt-BR": "Mais 1 mudança nesta versão.",
            "id-ID": "1 perubahan lain di versi ini.", "ja-JP": "このバージョンのその他の変更は1つ。", "ko-KR": "이번 버전의 다른 변경 사항 1가지.", "hi-IN": "इस संस्करण में 1 और बदलाव।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "improved",
                text: {
                  "en-US": "Stop unused local MCP servers from their menu in Plugins.",
                  "es-ES": "Cierra los servidores MCP locales sin uso desde Plugins.",
                  "fr-FR": "Arrête les serveurs MCP locaux inutilisés depuis Plugins.",
                  "de-DE": "Ungenutzte lokale MCP-Server in Plugins beenden lassen.",
                  "it-IT": "Chiudi i server MCP locali inutilizzati da Plugin.",
                  "pt-BR": "Feche servidores MCP locais sem uso pelo menu em Plugins.",
                  "id-ID": "Hentikan server MCP lokal yang tak dipakai dari Plugin.",
                  "ja-JP": "使っていないローカル MCP サーバーを Plugins から停止できます。",
                  "ko-KR": "쓰지 않는 로컬 MCP 서버를 Plugins에서 멈출 수 있어요.",
                  "hi-IN": "बिना इस्तेमाल के लोकल MCP सर्वर Plugins से बंद करें।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.66",
    date: "November 29, 2026",
    added: [
      "A turn that did work ends with a short recap under the reply, a question when the agent needs you and up to two next steps (Commit, Create PR, Verify); its first sentence shows under the session in the sidebar.",
      "Coming back to a session after five minutes or more shows two or three sentences on where it stands.",
      "When Claude Code hits its 5-hour limit, tick \"Continue at\" and the session picks up by itself once the limit resets.",
      "The agent can propose separate work as a card (New session or Do it here), and proposals you don't take wait under Pending tasks in the sidebar.",
      "Long sessions get chapters, with a floating index to jump between them.",
      "/demo records a task you do in your apps while you narrate it, lets you review the screenshots and has the agent draft a skill from it.",
      "Teach mode: the agent can point at a control in any app and walk you through it step by step.",
      "Remote machines can also be WSL distros on this PC or hosts a command opens (docker exec, coder ssh).",
      "Permission notifications have Allow and Deny buttons, and the taskbar icon shows how many sessions are waiting on you.",
      "Closing Nyxs or installing an update while sessions are working asks first, and can wait until they finish.",
      "Routines that missed their time while Nyxs was closed or the PC slept are caught when Nyxs opens, and Nyxs can wake the PC for the next one.",
      "New settings keep the PC awake while sessions work, stop unused local MCP servers after a while, and run Claude Code's commands in its own sandbox where the CLI offers it.",
      "Diagnostics lists the interface's latest freezes, and About shows how long start-up took.",
    ],
    improved: [
      "While the agent writes, only its reply redraws instead of the whole app, so long sessions stay smooth.",
      "Nyxs starts lighter: Settings, Terminal, Video and other views load when you first open them, and only your language is loaded.",
      "Long sessions open at their latest messages straight away and load earlier ones as you scroll up.",
      "@ mentions search the whole project, highlight the matching letters and keep up as files change.",
      "Saving a session only writes what's new, so long chats no longer stall while the agent works.",
      "Semantic search indexes faster with a much smaller index, and Grep and session search are faster and find text in files that aren't UTF-8.",
      "A session's worktree is created on its first write and reused when left clean, and a session with one can't write to the main copy.",
      "MCP servers keep their tools while connected, and a turn never waits more than 10 seconds for a slow one.",
      "Long sub-agents show a live line with what they're doing.",
      "The agent's instructions are tighter and cheaper, and it treats text from web pages, files and tools as data, not as instructions.",
      "Projects no longer carries a Beta badge.",
    ],
    fixed: [
      "A settings file that couldn't be read is no longer overwritten when you change a setting, a plugin or a cloud job.",
      "A busy worktree or SSH connection no longer holds up other projects.",
      "A reply cut short by the computer going to sleep is marked, with a button to continue it.",
      "Allow for this session, background commands, goal checks and delivery status update again as they change.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "A recap when a turn ends", "es-ES": "Resumen al cerrar el turno", "fr-FR": "Un bilan en fin de tour", "de-DE": "Am Ende ein Fazit",
            "it-IT": "Un riepilogo a fine turno", "pt-BR": "Um resumo ao fim do turno", "id-ID": "Ringkasan di akhir giliran", "ja-JP": "ターンの終わりにまとめ",
            "ko-KR": "턴이 끝나면 요약", "hi-IN": "टर्न के अंत में सारांश",
          },
          desc: {
            "en-US": "Under the reply: what it did, what it needs from you, and Commit or Create PR buttons.",
            "es-ES": "Bajo la respuesta: qué hizo, qué necesita de ti y botones como Commit o Crear PR.",
            "fr-FR": "Sous la réponse : ce qu'il a fait, ce qu'il attend de toi, et Commit ou Créer une PR.",
            "de-DE": "Unter der Antwort: was er tat, was er von dir braucht, und Knöpfe wie Commit.",
            "it-IT": "Sotto la risposta: cosa ha fatto, cosa gli serve e pulsanti come Commit o Crea PR.",
            "pt-BR": "Sob a resposta: o que fez, o que precisa de você e botões como Commit ou Criar PR.",
            "id-ID": "Di bawah balasan: apa yang dikerjakan, yang perlu darimu, dan tombol Commit atau PR.",
            "ja-JP": "返信の下に、やったこと・あなたに必要なこと・Commit や PR 作成のボタン。",
            "ko-KR": "답변 아래에 한 일, 필요한 것, 그리고 Commit·PR 만들기 버튼이 나와요.",
            "hi-IN": "जवाब के नीचे: क्या किया, आपसे क्या चाहिए, और Commit या PR बनाने के बटन।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "code",
                label: {
                  "en-US": "Editing login.ts", "es-ES": "Editando login.ts", "fr-FR": "Modifie login.ts", "de-DE": "Bearbeitet login.ts",
                  "it-IT": "Modifica login.ts", "pt-BR": "Editando login.ts", "id-ID": "Mengedit login.ts", "ja-JP": "login.ts を編集中",
                  "ko-KR": "login.ts 편집 중", "hi-IN": "एडिट: login.ts",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Login bug fixed", "es-ES": "Login arreglado", "fr-FR": "Connexion réparée", "de-DE": "Fehler behoben",
                  "it-IT": "Bug del login risolto", "pt-BR": "Login corrigido", "id-ID": "Bug login diperbaiki", "ja-JP": "ログインのバグを修正",
                  "ko-KR": "로그인 버그 수정", "hi-IN": "लॉगिन बग ठीक हुआ",
                },
              },
              {
                pose: "wave",
                label: {
                  "en-US": "Next step: Commit", "es-ES": "Siguiente: Commit", "fr-FR": "Ensuite : Commit", "de-DE": "Weiter: Commit",
                  "it-IT": "Poi: Commit", "pt-BR": "Próximo: Commit", "id-ID": "Berikutnya: Commit", "ja-JP": "次は Commit",
                  "ko-KR": "다음: Commit", "hi-IN": "अगला: Commit",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "It proposes side tasks", "es-ES": "Te propone tareas aparte", "fr-FR": "Il propose des tâches", "de-DE": "Er schlägt Aufgaben vor",
            "it-IT": "Ti propone altre attività", "pt-BR": "Ele propõe outras tarefas", "id-ID": "Agen mengusulkan tugas", "ja-JP": "別の作業を提案します",
            "ko-KR": "다른 작업을 제안해요", "hi-IN": "अलग काम सुझाता है",
          },
          desc: {
            "en-US": "Other work comes as a card: start it now or find it later under Pending tasks.",
            "es-ES": "El trabajo aparte llega como tarjeta: empiézalo ya o búscalo en Tareas pendientes.",
            "fr-FR": "Le reste arrive en carte : lance-le ou retrouve-le dans Tâches en attente.",
            "de-DE": "Anderes kommt als Karte: Starte es gleich oder später unter Offene Aufgaben.",
            "it-IT": "Il resto arriva come scheda: avvialo subito o trovalo in Attività in sospeso.",
            "pt-BR": "O resto vem como cartão: comece já ou encontre depois em Tarefas pendentes.",
            "id-ID": "Pekerjaan lain muncul sebagai kartu: mulai sekarang atau nanti di Tugas tertunda.",
            "ja-JP": "別の作業はカードで届きます。すぐ始めるか、あとで保留中のタスクから。",
            "ko-KR": "다른 작업은 카드로 와요. 바로 시작하거나 나중에 대기 중인 작업에서 찾아요.",
            "hi-IN": "अलग काम कार्ड बनकर आता है: अभी शुरू करें या बाद में बाकी काम में देखें।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "search",
                label: {
                  "en-US": "Found a slow query", "es-ES": "Consulta lenta", "fr-FR": "Requête lente", "de-DE": "Langsame Abfrage",
                  "it-IT": "Query lenta trovata", "pt-BR": "Consulta lenta", "id-ID": "Kueri lambat", "ja-JP": "遅いクエリを発見",
                  "ko-KR": "느린 쿼리 발견", "hi-IN": "धीमी क्वेरी मिली",
                },
              },
              {
                pose: "wave",
                label: {
                  "en-US": "New task proposed", "es-ES": "Tarea propuesta", "fr-FR": "Tâche proposée", "de-DE": "Neue Aufgabe",
                  "it-IT": "Attività proposta", "pt-BR": "Tarefa proposta", "id-ID": "Usul tugas baru", "ja-JP": "新しいタスクを提案",
                  "ko-KR": "새 작업 제안", "hi-IN": "नया काम सुझाया",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Teach it by showing", "es-ES": "Enséñale con una demo", "fr-FR": "Montre-lui une tâche", "de-DE": "Zeig es ihm einfach",
            "it-IT": "Insegnagli con una demo", "pt-BR": "Ensine mostrando", "id-ID": "Ajari dengan peragaan", "ja-JP": "やって見せて教える",
            "ko-KR": "직접 보여주며 가르쳐요", "hi-IN": "करके दिखाएँ, सिखाएँ",
          },
          desc: {
            "en-US": "/demo records a task while you narrate it, and the agent turns it into a skill.",
            "es-ES": "/demo graba una tarea mientras la narras, y el agente la convierte en una skill.",
            "fr-FR": "/demo enregistre une tâche pendant que tu la racontes, et l'agent en fait un skill.",
            "de-DE": "/demo zeichnet eine Aufgabe mit deiner Stimme auf; der Agent macht einen Skill daraus.",
            "it-IT": "/demo registra un'attività mentre la racconti e l'agente la trasforma in una skill.",
            "pt-BR": "/demo grava uma tarefa enquanto você narra, e o agente a transforma em uma skill.",
            "id-ID": "/demo merekam tugas sambil kamu menjelaskannya, lalu agen menjadikannya skill.",
            "ja-JP": "/demo で作業をナレーション付きで記録し、エージェントがスキルにします。",
            "ko-KR": "/demo가 설명하며 하는 작업을 녹화하고, 에이전트가 스킬로 만들어요.",
            "hi-IN": "/demo आपके बोलते हुए काम रिकॉर्ड करता है, और एजेंट उससे स्किल बनाता है।",
          },
          scene: {
            kind: "reply",
            quote: {
              "en-US": "First I open the invoices tab", "es-ES": "Primero abro las facturas", "fr-FR": "D'abord j'ouvre les factures",
              "de-DE": "Zuerst öffne ich die Rechnungen", "it-IT": "Prima apro le fatture", "pt-BR": "Primeiro abro as faturas",
              "id-ID": "Pertama, buka tab faktur", "ja-JP": "まず請求書タブを開いて", "ko-KR": "먼저 청구서 탭을 열고", "hi-IN": "पहले इनवॉइस खोलते हैं",
            },
            voice: true,
            attach: [{ icon: "file", label: "SKILL.md" }],
          },
        },
        {
          title: {
            "en-US": "Catch up when you return", "es-ES": "Al volver, un resumen", "fr-FR": "Un point à ton retour", "de-DE": "Kurzer Stand bei Rückkehr",
            "it-IT": "Al ritorno, un riepilogo", "pt-BR": "Um resumo quando voltar", "id-ID": "Ringkasan saat kembali", "ja-JP": "戻ったら現状をひと言で",
            "ko-KR": "돌아오면 상황 요약", "hi-IN": "लौटने पर सारांश",
          },
          desc: {
            "en-US": "Away five minutes or more? Two or three sentences say where the session stands.",
            "es-ES": "¿Fuera cinco minutos o más? Dos o tres frases te dicen cómo va la sesión.",
            "fr-FR": "Absent cinq minutes ou plus ? Deux ou trois phrases te disent où en est la session.",
            "de-DE": "Fünf Minuten oder länger weg? Zwei, drei Sätze sagen dir, wo die Sitzung steht.",
            "it-IT": "Via da cinque minuti o più? Due o tre frasi ti dicono a che punto è la sessione.",
            "pt-BR": "Ficou fora cinco minutos ou mais? Duas ou três frases dizem como está a sessão.",
            "id-ID": "Pergi lima menit atau lebih? Dua atau tiga kalimat merangkum posisi sesi.",
            "ja-JP": "5分以上離れていたら、セッションの現状を2〜3文で伝えます。",
            "ko-KR": "5분 이상 자리를 비우면 세션 상황을 두세 문장으로 알려 줘요.",
            "hi-IN": "पाँच मिनट या ज़्यादा दूर रहे? दो-तीन वाक्य बताते हैं कि सत्र कहाँ है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "sleep",
                label: {
                  "en-US": "Away for 20 min", "es-ES": "20 min fuera", "fr-FR": "Absent 20 min", "de-DE": "20 Min. weg",
                  "it-IT": "Via da 20 min", "pt-BR": "Fora há 20 min", "id-ID": "Pergi 20 menit", "ja-JP": "20分離席中",
                  "ko-KR": "20분 자리 비움", "hi-IN": "20 मिनट दूर",
                },
              },
              {
                pose: "wave",
                label: {
                  "en-US": "Welcome back!", "es-ES": "¡Hola de nuevo!", "fr-FR": "Re-bonjour !", "de-DE": "Willkommen zurück!",
                  "it-IT": "Bentornato!", "pt-BR": "Bem-vindo de volta!", "id-ID": "Selamat datang lagi!", "ja-JP": "おかえりなさい！",
                  "ko-KR": "다시 오셨네요!", "hi-IN": "फिर से स्वागत है!",
                },
              },
              {
                pose: "rest",
                label: {
                  "en-US": "2 of 3 steps done", "es-ES": "2 de 3 pasos hechos", "fr-FR": "2 étapes sur 3 faites", "de-DE": "2 von 3 fertig",
                  "it-IT": "2 passi su 3 fatti", "pt-BR": "2 de 3 etapas feitas", "id-ID": "2 dari 3 selesai", "ja-JP": "3ステップ中2つ完了",
                  "ko-KR": "3단계 중 2개 완료", "hi-IN": "3 में से 2 कदम पूरे",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "Two more highlights of this version.", "es-ES": "Dos novedades más de esta versión.", "fr-FR": "Deux autres nouveautés de cette version.",
            "de-DE": "Zwei weitere Highlights dieser Version.", "it-IT": "Altre due novità di questa versione.", "pt-BR": "Mais duas novidades desta versão.",
            "id-ID": "Dua sorotan lain di versi ini.", "ja-JP": "このバージョンのその他の注目点を2つ。", "ko-KR": "이번 버전의 다른 주요 변경 2가지.", "hi-IN": "इस संस्करण की 2 और खास बातें।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "new",
                text: {
                  "en-US": "Chapters in long sessions, with an index to jump between them.",
                  "es-ES": "Capítulos en las sesiones largas, con un índice para saltar.",
                  "fr-FR": "Des chapitres dans les longues sessions, avec un index.",
                  "de-DE": "Kapitel in langen Sitzungen, mit Index zum Springen.",
                  "it-IT": "Capitoli nelle sessioni lunghe, con un indice per saltare.",
                  "pt-BR": "Capítulos em sessões longas, com um índice para navegar.",
                  "id-ID": "Bab di sesi panjang, dengan indeks untuk berpindah.",
                  "ja-JP": "長いセッションに章と、移動用の目次が付きます。",
                  "ko-KR": "긴 세션에 챕터와 이동용 목차가 생겨요.",
                  "hi-IN": "लंबे सत्रों में अध्याय, और उनमें जाने के लिए सूची।",
                },
              },
              {
                tag: "improved",
                text: {
                  "en-US": "Much lighter: only the reply redraws while the agent writes.",
                  "es-ES": "Mucho más ligera: al escribir solo se redibuja la respuesta.",
                  "fr-FR": "Bien plus légère : seule la réponse se redessine en direct.",
                  "de-DE": "Viel leichter: Beim Schreiben ändert sich nur die Antwort.",
                  "it-IT": "Molto più leggera: si ridisegna solo la risposta.",
                  "pt-BR": "Bem mais leve: só a resposta se redesenha durante a escrita.",
                  "id-ID": "Jauh lebih ringan: saat menulis, hanya balasan yang berubah.",
                  "ja-JP": "大幅に軽量化。書き込み中は返信だけを再描画します。",
                  "ko-KR": "훨씬 가벼워졌어요. 작성 중에는 답변만 다시 그려요.",
                  "hi-IN": "कहीं हल्का: लिखते समय सिर्फ़ जवाब दोबारा बनता है।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.65",
    date: "November 29, 2026",
    added: [
      "Each project thread has its own fuzzy mascot that breathes, blinks and follows your pointer in the thread list, the coordinator's cards and the thread's header; change its shape, color and eyes whenever you like.",
      "Thread settings give a thread its title, a focus tag next to it, its own instructions, its model and effort, and the folders it may change: the agent can't write outside them.",
    ],
    improved: [
      "Deleting a project or a thread also removes its worktrees; one with uncommitted changes is kept, and Nyxs tells you which.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "A mascot for each thread", "es-ES": "Una mascota por hilo", "fr-FR": "Une mascotte par fil", "de-DE": "Maskottchen je Thread",
            "it-IT": "Una mascotte per thread", "pt-BR": "Um mascote por thread", "id-ID": "Maskot untuk tiap utas", "ja-JP": "スレッドごとのマスコット",
            "ko-KR": "스레드마다 마스코트", "hi-IN": "हर थ्रेड का मैस्कॉट",
          },
          desc: {
            "en-US": "Each thread has a fuzzy mascot that blinks. Pick its shape, color and eyes.",
            "es-ES": "Cada hilo tiene una mascota peluda que parpadea. Elige su forma, color y ojos.",
            "fr-FR": "Chaque fil a sa mascotte poilue animée. Choisis sa forme, sa couleur et ses yeux.",
            "de-DE": "Jeder Thread hat ein flauschiges Maskottchen. Wähle Form, Farbe und Augen.",
            "it-IT": "Ogni thread ha una mascotte pelosa animata. Scegli forma, colore e occhi.",
            "pt-BR": "Cada thread tem um mascote peludo que pisca. Escolha forma, cor e olhos.",
            "id-ID": "Tiap utas punya maskot berbulu yang berkedip. Pilih bentuk, warna, dan mata.",
            "ja-JP": "スレッドごとに、まばたきするふわふわのマスコット。形・色・目を選べます。",
            "ko-KR": "스레드마다 눈을 깜빡이는 털복숭이 마스코트가 있어요. 모양, 색, 눈을 골라요.",
            "hi-IN": "हर थ्रेड का रोएँदार मैस्कॉट पलक झपकाता है। आकार, रंग, आँखें चुनें।",
          },
          scene: { kind: "icon", icon: "palette" },
        },
        {
          title: {
            "en-US": "Settings for each thread", "es-ES": "Ajustes de cada hilo", "fr-FR": "Réglages de chaque fil", "de-DE": "Einstellungen pro Thread",
            "it-IT": "Impostazioni del thread", "pt-BR": "Ajustes de cada thread", "id-ID": "Pengaturan tiap utas", "ja-JP": "スレッドごとの設定",
            "ko-KR": "스레드별 설정", "hi-IN": "हर थ्रेड की सेटिंग",
          },
          desc: {
            "en-US": "Give each thread its own instructions and model, and only the folders you pick.",
            "es-ES": "Cada hilo con sus instrucciones y su modelo, y solo las carpetas que elijas.",
            "fr-FR": "Un fil peut avoir ses instructions, son modèle et ses dossiers autorisés.",
            "de-DE": "Eigene Anweisungen und Modell pro Thread, nur in Ordnern, die du erlaubst.",
            "it-IT": "Istruzioni e modello per ogni thread, e solo le cartelle che scegli tu.",
            "pt-BR": "Instruções e modelo por thread, e só as pastas que você escolher.",
            "id-ID": "Instruksi dan model sendiri per utas, dan hanya folder yang kamu pilih.",
            "ja-JP": "スレッドごとに指示とモデルを設定し、変更できるフォルダーも選べます。",
            "ko-KR": "스레드마다 지침과 모델을 정하고, 바꿀 수 있는 폴더도 골라요.",
            "hi-IN": "हर थ्रेड के अपने निर्देश और मॉडल, और सिर्फ़ आपके चुने फ़ोल्डर।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "code",
                label: {
                  "en-US": "Editing src/app.ts", "es-ES": "Editando src/app.ts", "fr-FR": "Modifie src/app.ts", "de-DE": "Bearbeite src/app.ts",
                  "it-IT": "Modifico src/app.ts", "pt-BR": "Editando src/app.ts", "id-ID": "Mengedit src/app.ts", "ja-JP": "src/app.ts を編集中",
                  "ko-KR": "src/app.ts 수정 중", "hi-IN": "src/app.ts बदल रहा है",
                },
              },
              {
                pose: "shy",
                label: {
                  "en-US": "docs/ is off limits", "es-ES": "docs/ no se toca", "fr-FR": "docs/ est interdit", "de-DE": "docs/ ist tabu",
                  "it-IT": "docs/ è vietato", "pt-BR": "Sem acesso a docs/", "id-ID": "docs/ tidak boleh", "ja-JP": "docs/ は対象外",
                  "ko-KR": "docs/는 제외", "hi-IN": "docs/ की अनुमति नहीं",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "1 more change in this version.", "es-ES": "1 cambio más en esta versión.", "fr-FR": "Un autre changement dans cette version.",
            "de-DE": "Eine weitere Änderung in dieser Version.", "it-IT": "Un'altra modifica in questa versione.", "pt-BR": "Mais 1 mudança nesta versão.",
            "id-ID": "1 perubahan lain di versi ini.", "ja-JP": "このバージョンのその他の変更は1つ。", "ko-KR": "이번 버전의 다른 변경 사항 1가지.", "hi-IN": "इस संस्करण में 1 और बदलाव।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "improved",
                text: {
                  "en-US": "Deleting a project or thread also removes its worktrees.",
                  "es-ES": "Borrar un proyecto o un hilo también quita sus worktrees.",
                  "fr-FR": "Supprimer un projet ou un fil retire aussi ses worktrees.",
                  "de-DE": "Gelöschte Projekte und Threads räumen ihre Worktrees auf.",
                  "it-IT": "Eliminare un progetto o un thread rimuove anche i worktree.",
                  "pt-BR": "Apagar um projeto ou thread também remove seus worktrees.",
                  "id-ID": "Menghapus proyek atau utas juga menghapus worktree-nya.",
                  "ja-JP": "プロジェクトやスレッドを削除すると worktree も消えます。",
                  "ko-KR": "프로젝트나 스레드를 지우면 worktree도 함께 지워져요.",
                  "hi-IN": "प्रोजेक्ट या थ्रेड हटाने पर उसके worktree भी हटते हैं।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.64",
    date: "November 26, 2026",
    added: [
      "Projects (beta): one conversation with a coordinator that answers quick questions itself and opens a thread for each real task, with an overview of what waits on you, what is working and what is ready to review.",
      "Threads can run in the Nyxs cloud (private beta): an isolated container keeps working with your computer off, pushes a branch and opens a draft pull request.",
      "Settings › Cloud chooses which provider keys the cloud may use, and takes your Claude Code and GitHub tokens.",
      "Each plugin has its own page with what it adds, its files and its version, like in Claude.",
      "GitHub connects in one click with Nyxs's own app.",
    ],
    improved: [
      "Connecting a service shows a short spinner while the browser opens, and never stays on \"Connecting\".",
      "Privacy says what goes to Nyxs servers when a thread runs in the cloud.",
    ],
    fixed: [
      "The agent can upload files in the built-in browser without it hanging.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Projects (beta)", "es-ES": "Proyectos (beta)", "fr-FR": "Projets (bêta)", "de-DE": "Projekte (Beta)",
            "it-IT": "Progetti (beta)", "pt-BR": "Projetos (beta)", "id-ID": "Proyek (beta)", "ja-JP": "プロジェクト（ベータ）",
            "ko-KR": "프로젝트 (베타)", "hi-IN": "प्रोजेक्ट (बीटा)",
          },
          desc: {
            "en-US": "Ask a project for anything: it opens a thread per task and reports back.",
            "es-ES": "Pídele cosas a un proyecto: abre un hilo por tarea y te avisa al terminar.",
            "fr-FR": "Demande au projet : il ouvre un fil par tâche et te prévient à la fin.",
            "de-DE": "Frag ein Projekt: Es öffnet pro Aufgabe einen Thread und meldet sich.",
            "it-IT": "Chiedi al progetto: apre un thread per attività e ti avvisa alla fine.",
            "pt-BR": "Peça ao projeto: ele abre uma thread por tarefa e avisa ao terminar.",
            "id-ID": "Minta apa saja ke proyek: ia membuka utas per tugas dan melapor.",
            "ja-JP": "頼むとタスクごとにスレッドを開き、終わったら知らせます。",
            "ko-KR": "프로젝트에 요청하면 작업마다 스레드를 열고 끝나면 알려 줘요.",
            "hi-IN": "प्रोजेक्ट से कहें: हर काम का थ्रेड खुलता है और पूरा होने पर बताता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "think",
                label: {
                  "en-US": "Opening 2 threads", "es-ES": "Abriendo 2 hilos", "fr-FR": "Ouvre 2 fils", "de-DE": "Öffne 2 Threads",
                  "it-IT": "Apro 2 thread", "pt-BR": "Abrindo 2 threads", "id-ID": "Membuka 2 utas", "ja-JP": "スレッドを2つ作成",
                  "ko-KR": "스레드 2개 여는 중", "hi-IN": "2 थ्रेड खोल रहा है",
                },
              },
              {
                pose: "code",
                label: {
                  "en-US": "2 threads working", "es-ES": "2 hilos trabajando", "fr-FR": "2 fils au travail", "de-DE": "2 Threads arbeiten",
                  "it-IT": "2 thread al lavoro", "pt-BR": "2 threads ativas", "id-ID": "2 utas bekerja", "ja-JP": "2つが作業中",
                  "ko-KR": "스레드 2개 작업 중", "hi-IN": "2 थ्रेड काम पर",
                },
              },
            ],
            placeholder: {
              "en-US": "Fix the login and the docs", "es-ES": "Arregla el login y la doc", "fr-FR": "Répare le login et la doc",
              "de-DE": "Repariere Login und Doku", "it-IT": "Sistema login e documenti", "pt-BR": "Corrija o login e a doc",
              "id-ID": "Perbaiki login dan dokumen", "ja-JP": "ログインと説明書を直して", "ko-KR": "로그인이랑 문서 고쳐 줘",
              "hi-IN": "लॉगिन और डॉक्स ठीक करो",
            },
          },
        },
        {
          title: {
            "en-US": "Threads in the cloud", "es-ES": "Hilos en la nube", "fr-FR": "Fils dans le cloud", "de-DE": "Threads in der Cloud",
            "it-IT": "Thread nel cloud", "pt-BR": "Threads na nuvem", "id-ID": "Utas di cloud", "ja-JP": "クラウドのスレッド",
            "ko-KR": "클라우드 스레드", "hi-IN": "क्लाउड में थ्रेड",
          },
          desc: {
            "en-US": "A thread can run in the Nyxs cloud and keep working with your computer off.",
            "es-ES": "Un hilo puede trabajar en la nube de Nyxs y seguir con tu equipo apagado.",
            "fr-FR": "Un fil peut tourner dans le cloud Nyxs, même ordinateur éteint.",
            "de-DE": "Ein Thread kann in der Nyxs-Cloud laufen, auch wenn dein PC aus ist.",
            "it-IT": "Un thread può lavorare nel cloud di Nyxs anche a computer spento.",
            "pt-BR": "Uma thread pode rodar na nuvem do Nyxs com o computador desligado.",
            "id-ID": "Utas bisa berjalan di cloud Nyxs meski komputermu mati.",
            "ja-JP": "スレッドは Nyxs のクラウドで動き、PC を切っても作業を続けます。",
            "ko-KR": "스레드는 Nyxs 클라우드에서 실행돼 컴퓨터가 꺼져도 계속 작업해요.",
            "hi-IN": "थ्रेड Nyxs क्लाउड में चल सकता है, कंप्यूटर बंद होने पर भी।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "sleep",
                label: {
                  "en-US": "Your computer is off", "es-ES": "Tu equipo, apagado", "fr-FR": "Ordinateur éteint", "de-DE": "Dein PC ist aus",
                  "it-IT": "Computer spento", "pt-BR": "PC desligado", "id-ID": "Komputer mati", "ja-JP": "PC は電源オフ",
                  "ko-KR": "컴퓨터 꺼짐", "hi-IN": "कंप्यूटर बंद",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Pull request ready", "es-ES": "Pull request listo", "fr-FR": "Pull request prête", "de-DE": "Pull Request bereit",
                  "it-IT": "Pull request pronta", "pt-BR": "Pull request pronto", "id-ID": "Pull request siap", "ja-JP": "PR が完成",
                  "ko-KR": "풀 리퀘스트 준비됨", "hi-IN": "पुल रिक्वेस्ट तैयार",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "A page for each plugin", "es-ES": "Una página por plugin", "fr-FR": "Une page par plugin", "de-DE": "Eine Seite pro Plugin",
            "it-IT": "Una pagina per plugin", "pt-BR": "Uma página por plugin", "id-ID": "Halaman tiap plugin", "ja-JP": "プラグインごとのページ",
            "ko-KR": "플러그인별 페이지", "hi-IN": "हर प्लगइन का पेज",
          },
          desc: {
            "en-US": "See what a plugin adds, its files and its version, and keep it up to date.",
            "es-ES": "Mira qué añade cada plugin, sus archivos y su versión, y mantenlo al día.",
            "fr-FR": "Vois ce qu'ajoute un plugin, ses fichiers et sa version, et mets-le à jour.",
            "de-DE": "Sieh, was ein Plugin bringt, seine Dateien und Version, und halte es aktuell.",
            "it-IT": "Vedi cosa aggiunge un plugin, i file e la versione, e tienilo aggiornato.",
            "pt-BR": "Veja o que um plugin traz, seus arquivos e versão, e mantenha-o em dia.",
            "id-ID": "Lihat isi plugin, berkas dan versinya, lalu jaga tetap terbaru.",
            "ja-JP": "プラグインの中身、ファイル、バージョンを確認して最新に保てます。",
            "ko-KR": "플러그인 구성, 파일, 버전을 보고 최신으로 유지하세요.",
            "hi-IN": "प्लगइन में क्या है, उसकी फ़ाइलें और वर्शन देखें, उसे अपडेट रखें।",
          },
          scene: { kind: "icon", icon: "layers" },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "2 more changes in this version.", "es-ES": "2 cambios más en esta versión.", "fr-FR": "2 autres changements dans cette version.",
            "de-DE": "2 weitere Änderungen in dieser Version.", "it-IT": "Altre 2 modifiche in questa versione.", "pt-BR": "Mais 2 mudanças nesta versão.",
            "id-ID": "2 perubahan lain di versi ini.", "ja-JP": "このバージョンのその他の変更は2つ。", "ko-KR": "이번 버전의 다른 변경 사항 2가지.", "hi-IN": "इस संस्करण में 2 और बदलाव।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "new",
                text: {
                  "en-US": "GitHub connects in one click with Nyxs's own app.",
                  "es-ES": "GitHub se conecta con un clic, con la app de Nyxs.",
                  "fr-FR": "GitHub se connecte en un clic, avec l'app de Nyxs.",
                  "de-DE": "GitHub verbindet sich mit einem Klick über die Nyxs-App.",
                  "it-IT": "GitHub si collega con un clic, con l'app di Nyxs.",
                  "pt-BR": "O GitHub conecta com um clique, pelo app do Nyxs.",
                  "id-ID": "GitHub tersambung sekali klik lewat aplikasi Nyxs.",
                  "ja-JP": "GitHub が Nyxs のアプリでワンクリック接続。",
                  "ko-KR": "GitHub를 Nyxs 앱으로 클릭 한 번에 연결해요.",
                  "hi-IN": "GitHub अब Nyxs ऐप से एक क्लिक में जुड़ता है।",
                },
              },
              {
                tag: "fixed",
                text: {
                  "en-US": "The agent uploads files in the browser without hanging.",
                  "es-ES": "El agente sube archivos en el navegador sin colgarse.",
                  "fr-FR": "L'agent envoie des fichiers dans le navigateur sans bloquer.",
                  "de-DE": "Der Agent lädt im Browser Dateien hoch, ohne zu hängen.",
                  "it-IT": "L'agente carica file nel browser senza bloccarsi.",
                  "pt-BR": "O agente envia arquivos no navegador sem travar.",
                  "id-ID": "Agen mengunggah berkas di browser tanpa macet.",
                  "ja-JP": "ブラウザでのファイルのアップロードで止まりません。",
                  "ko-KR": "에이전트가 브라우저에서 파일을 올려도 멈추지 않아요.",
                  "hi-IN": "एजेंट ब्राउज़र में फ़ाइलें अपलोड करते हुए अटकता नहीं।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.63",
    date: "November 26, 2026",
    added: [
      "Codex, Grok, Cursor and Antigravity chats suggest your next message too.",
    ],
    improved: [
      "The suggested next message reads the whole conversation, including what the agent did: with Claude Code it comes from Claude Code itself, as in its desktop app.",
      "Suggestions no longer offer options the reply never gave or steps already done, such as opening a pull request that was just opened.",
      "Plugins, Scheduled, Artifacts and Customize hide the browser, previews and terminal; back in the chat they are as you left them.",
      "Signing in is safer: your session no longer passes through the browser's address bar or history.",
      "The page the browser shows after signing in or connecting a service shows Nyxs next to that service.",
    ],
    fixed: [
      "Signing in no longer ends with \"connection refused\" in the browser although it worked.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Smarter suggestions", "es-ES": "Sugerencias más listas", "fr-FR": "Suggestions plus fines",
            "de-DE": "Bessere Vorschläge", "it-IT": "Suggerimenti migliori", "pt-BR": "Sugestões mais espertas",
            "id-ID": "Saran lebih cerdas", "ja-JP": "賢くなった入力候補", "ko-KR": "더 똑똑한 추천", "hi-IN": "बेहतर सुझाव",
          },
          desc: {
            "en-US": "Your next message, suggested from the whole chat. Press Tab to use it.",
            "es-ES": "Tu siguiente mensaje, sugerido a partir de todo el chat. Pulsa Tab.",
            "fr-FR": "Ton prochain message, suggéré d'après tout le chat. Appuie sur Tab.",
            "de-DE": "Deine nächste Nachricht, aus dem ganzen Chat. Mit Tab übernehmen.",
            "it-IT": "Il prossimo messaggio, suggerito da tutta la chat. Premi Tab.",
            "pt-BR": "Sua próxima mensagem, sugerida pelo chat inteiro. Tecle Tab.",
            "id-ID": "Pesan berikutnya, disarankan dari seluruh obrolan. Tekan Tab.",
            "ja-JP": "チャット全体から次のメッセージを提案。Tab で入力できます。",
            "ko-KR": "대화 전체를 보고 다음 메시지를 추천해요. Tab으로 입력하세요.",
            "hi-IN": "पूरी चैट से अगला संदेश सुझाया जाता है। Tab दबाकर लें।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "search",
                label: {
                  "en-US": "Reading the chat", "es-ES": "Leyendo el chat", "fr-FR": "Lit le chat",
                  "de-DE": "Lese den Chat", "it-IT": "Leggo la chat", "pt-BR": "Lendo o chat",
                  "id-ID": "Membaca obrolan", "ja-JP": "チャットを確認中", "ko-KR": "대화 읽는 중", "hi-IN": "चैट पढ़ रहा है",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Suggestion ready", "es-ES": "Sugerencia lista", "fr-FR": "Suggestion prête",
                  "de-DE": "Vorschlag bereit", "it-IT": "Ecco il consiglio", "pt-BR": "Sugestão pronta",
                  "id-ID": "Saran siap", "ja-JP": "候補を用意", "ko-KR": "추천 준비됨", "hi-IN": "सुझाव तैयार",
                },
              },
            ],
            placeholder: {
              "en-US": "Run the tests", "es-ES": "Ejecuta los tests", "fr-FR": "Lance les tests", "de-DE": "Starte die Tests",
              "it-IT": "Esegui i test", "pt-BR": "Rode os testes", "id-ID": "Jalankan tes", "ja-JP": "テストを実行して",
              "ko-KR": "테스트 실행해 줘", "hi-IN": "टेस्ट चलाओ",
            },
          },
        },
        {
          title: {
            "en-US": "Room for full pages", "es-ES": "Páginas a todo el ancho", "fr-FR": "Pages en pleine largeur",
            "de-DE": "Seiten mit mehr Platz", "it-IT": "Pagine più ampie", "pt-BR": "Páginas mais amplas",
            "id-ID": "Halaman lebih lega", "ja-JP": "ページを全幅で", "ko-KR": "페이지를 넓게", "hi-IN": "चौड़े पेज",
          },
          desc: {
            "en-US": "Pages like Plugins hide the browser. Back in the chat, it's as you left it.",
            "es-ES": "Páginas como Plugins ocultan el navegador. En el chat sigue como lo dejaste.",
            "fr-FR": "Les pages comme Plugins masquent le navigateur, intact au retour au chat.",
            "de-DE": "Seiten wie Plugins blenden den Browser aus; im Chat ist er wie zuvor.",
            "it-IT": "Pagine come Plugin nascondono il browser; in chat lo ritrovi com'era.",
            "pt-BR": "Páginas como Plugins ocultam o navegador; no chat ele volta como estava.",
            "id-ID": "Halaman seperti Plugin menyembunyikan browser; di obrolan tetap sama.",
            "ja-JP": "プラグインなどのページではブラウザを隠し、チャットで元どおりに。",
            "ko-KR": "플러그인 같은 페이지에선 브라우저를 숨기고 채팅에선 그대로예요.",
            "hi-IN": "प्लगइन जैसे पेज ब्राउज़र छिपाते हैं; चैट में वह पहले जैसा मिलता है।",
          },
          scene: { kind: "icon", icon: "panel" },
        },
        {
          title: {
            "en-US": "Safer sign-in", "es-ES": "Acceso más seguro", "fr-FR": "Connexion plus sûre",
            "de-DE": "Sicherere Anmeldung", "it-IT": "Accesso più sicuro", "pt-BR": "Login mais seguro",
            "id-ID": "Masuk lebih aman", "ja-JP": "より安全なログイン", "ko-KR": "더 안전한 로그인", "hi-IN": "सुरक्षित साइन-इन",
          },
          desc: {
            "en-US": "Your session no longer passes through the browser's address bar or history.",
            "es-ES": "Tu sesión ya no pasa por la barra de direcciones ni el historial.",
            "fr-FR": "Ta session ne passe plus par la barre d'adresse ni l'historique.",
            "de-DE": "Deine Sitzung landet nicht mehr in Adressleiste oder Verlauf.",
            "it-IT": "La sessione non passa più dalla barra degli indirizzi né dalla cronologia.",
            "pt-BR": "Sua sessão não passa mais pela barra de endereço nem pelo histórico.",
            "id-ID": "Sesi Anda tak lagi lewat bilah alamat atau riwayat browser.",
            "ja-JP": "セッションがブラウザのアドレスバーや履歴を通らなくなりました。",
            "ko-KR": "세션이 더 이상 브라우저 주소창이나 기록을 거치지 않아요.",
            "hi-IN": "आपका सेशन अब ब्राउज़र के एड्रेस बार या हिस्ट्री से नहीं गुज़रता।",
          },
          scene: { kind: "icon", icon: "shield" },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Dan juga", "ja-JP": "そのほか", "ko-KR": "그리고", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "Smaller changes in this version.", "es-ES": "Cambios más pequeños de esta versión.",
            "fr-FR": "Petits changements de cette version.", "de-DE": "Kleinere Änderungen dieser Version.",
            "it-IT": "Modifiche minori di questa versione.", "pt-BR": "Mudanças menores desta versão.",
            "id-ID": "Perubahan kecil di versi ini.", "ja-JP": "このバージョンの小さな変更。",
            "ko-KR": "이번 버전의 작은 변경 사항.", "hi-IN": "इस संस्करण के छोटे बदलाव।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "new",
                text: {
                  "en-US": "Suggestions in Codex, Grok, Cursor and Antigravity",
                  "es-ES": "Sugerencias en Codex, Grok, Cursor y Antigravity",
                  "fr-FR": "Suggestions dans Codex, Grok, Cursor et Antigravity",
                  "de-DE": "Vorschläge in Codex, Grok, Cursor und Antigravity",
                  "it-IT": "Suggerimenti in Codex, Grok, Cursor e Antigravity",
                  "pt-BR": "Sugestões no Codex, Grok, Cursor e Antigravity",
                  "id-ID": "Saran di Codex, Grok, Cursor, dan Antigravity",
                  "ja-JP": "Codex・Grok・Cursor・Antigravity でも候補",
                  "ko-KR": "Codex, Grok, Cursor, Antigravity에서도 추천",
                  "hi-IN": "Codex, Grok, Cursor और Antigravity में सुझाव",
                },
              },
              {
                tag: "fixed",
                text: {
                  "en-US": "Signing in no longer ends in \"connection refused\"",
                  "es-ES": "Entrar ya no acaba en \"conexión rechazada\"",
                  "fr-FR": "La connexion ne finit plus en « connexion refusée »",
                  "de-DE": "Anmelden endet nicht mehr mit „Verbindung abgelehnt“",
                  "it-IT": "L'accesso non finisce più con «connessione rifiutata»",
                  "pt-BR": "O login não termina mais em \"conexão recusada\"",
                  "id-ID": "Masuk tak lagi berakhir \"koneksi ditolak\"",
                  "ja-JP": "ログイン後の「接続拒否」を修正",
                  "ko-KR": "로그인 후 '연결 거부'가 뜨지 않아요",
                  "hi-IN": "साइन-इन अब \"कनेक्शन अस्वीकृत\" पर खत्म नहीं होता",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.62",
    date: "November 26, 2026",
    added: [
      "Gmail and Google Calendar connect in one click: Connect, pick your Google account, and the agent can search and read your email, write reply drafts, apply labels, read your events and create them.",
      "When Gmail or Google Calendar asks to confirm an action, the question appears in the chat with Allow once and Don't allow.",
      "Claude Code models can use the connectors you added in Nyxs, such as Gmail and Google Calendar.",
      "A connector's page shows its status, address, tools (with Show all and a search), how it signs in and who publishes it.",
      "One menu button at the top left holds File, Edit, View, Go and Help.",
    ],
    improved: [
      "Connectors ask Google only for the permissions they use.",
      "The image viewer has its pencil and close buttons next to the image and a lighter background, and marking up an attached image saves over it instead of adding a new one.",
      "Plugin themes only change the chat: Scheduled, Artifacts, Plugins, the sidebar and the title bar keep the app's look.",
      "In a chat that used Gmail or Google Calendar, Nyxs doesn't suggest your next message, so nothing from that chat leaves for a helper model.",
    ],
    fixed: [
      "Gmail no longer fails with \"Header mismatch\" when the agent uses it.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Gmail and Calendar", "es-ES": "Gmail y Calendar", "fr-FR": "Gmail et Agenda",
            "de-DE": "Gmail und Kalender", "it-IT": "Gmail e Calendar", "pt-BR": "Gmail e Agenda",
            "id-ID": "Gmail dan Kalender", "ja-JP": "Gmail とカレンダー", "ko-KR": "Gmail과 캘린더", "hi-IN": "Gmail और कैलेंडर",
          },
          desc: {
            "en-US": "Connect them in one click: the agent reads, drafts and schedules.",
            "es-ES": "Conéctalos con un clic: el agente lee, redacta y agenda.",
            "fr-FR": "Connecte-les en un clic : l'agent lit, rédige et planifie.",
            "de-DE": "Mit einem Klick verbinden: der Agent liest, entwirft, plant.",
            "it-IT": "Collegali con un clic: l'agente legge, scrive e pianifica.",
            "pt-BR": "Conecte com um clique: o agente lê, rascunha e agenda.",
            "id-ID": "Hubungkan sekali klik: agen membaca, menulis, menjadwalkan.",
            "ja-JP": "ワンクリックで接続。エージェントが読み、書き、予定を入れます。",
            "ko-KR": "한 번에 연결하면 에이전트가 읽고, 쓰고, 일정을 잡아요.",
            "hi-IN": "एक क्लिक में जोड़ें: एजेंट पढ़ता, लिखता और शेड्यूल करता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "search",
                label: {
                  "en-US": "Searching Gmail", "es-ES": "Buscando en Gmail", "fr-FR": "Parcourt Gmail",
                  "de-DE": "Durchsuche Gmail", "it-IT": "Cerco in Gmail", "pt-BR": "Buscando no Gmail",
                  "id-ID": "Mencari di Gmail", "ja-JP": "Gmail を検索中", "ko-KR": "Gmail 검색 중", "hi-IN": "Gmail में खोज",
                },
              },
              {
                pose: "code",
                label: {
                  "en-US": "Drafting a reply", "es-ES": "Redactando", "fr-FR": "Rédige une réponse",
                  "de-DE": "Schreibe Entwurf", "it-IT": "Scrivo la bozza", "pt-BR": "Escrevendo resposta",
                  "id-ID": "Menyusun balasan", "ja-JP": "返信を下書き中", "ko-KR": "답장 작성 중", "hi-IN": "जवाब लिख रहा है",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Meeting created", "es-ES": "Reunión creada", "fr-FR": "Réunion créée",
                  "de-DE": "Termin erstellt", "it-IT": "Riunione creata", "pt-BR": "Reunião criada",
                  "id-ID": "Rapat dibuat", "ja-JP": "会議を作成", "ko-KR": "회의 생성됨", "hi-IN": "मीटिंग बनी",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Claude Code connectors", "es-ES": "Conectores en Claude Code", "fr-FR": "Connecteurs Claude Code",
            "de-DE": "Claude-Code-Konnektoren", "it-IT": "Connettori in Claude Code", "pt-BR": "Conectores no Claude Code",
            "id-ID": "Konektor di Claude Code", "ja-JP": "Claude Code でコネクター", "ko-KR": "Claude Code 커넥터", "hi-IN": "Claude Code में कनेक्टर",
          },
          desc: {
            "en-US": "Claude Code models now use the connectors you added in Nyxs.",
            "es-ES": "Los modelos de Claude Code ya usan tus conectores de Nyxs.",
            "fr-FR": "Les modèles Claude Code utilisent tes connecteurs Nyxs.",
            "de-DE": "Claude-Code-Modelle nutzen jetzt deine Nyxs-Konnektoren.",
            "it-IT": "I modelli Claude Code usano i tuoi connettori di Nyxs.",
            "pt-BR": "Os modelos do Claude Code usam seus conectores do Nyxs.",
            "id-ID": "Model Claude Code kini memakai konektor Nyxs Anda.",
            "ja-JP": "Claude Code のモデルも Nyxs のコネクターを使えます。",
            "ko-KR": "Claude Code 모델도 Nyxs 커넥터를 사용해요.",
            "hi-IN": "Claude Code मॉडल अब आपके Nyxs कनेक्टर इस्तेमाल करते हैं।",
          },
          scene: { kind: "icon", icon: "bot" },
        },
        {
          title: {
            "en-US": "Everything in one menu", "es-ES": "Todo en un menú", "fr-FR": "Tout dans un menu",
            "de-DE": "Alles in einem Menü", "it-IT": "Tutto in un menu", "pt-BR": "Tudo em um menu",
            "id-ID": "Semua dalam satu menu", "ja-JP": "メニューをひとつに", "ko-KR": "메뉴를 하나로", "hi-IN": "सब एक मेनू में",
          },
          desc: {
            "en-US": "File, Edit, View, Go and Help, in the button at the top left.",
            "es-ES": "Archivo, Edición, Ver, Ir y Ayuda, en el botón de arriba.",
            "fr-FR": "Fichier, Édition, Affichage, Aller et Aide, en haut à gauche.",
            "de-DE": "Datei, Bearbeiten, Ansicht, Gehe zu und Hilfe oben links.",
            "it-IT": "File, Modifica, Visualizza, Vai e Aiuto, in alto a sinistra.",
            "pt-BR": "Arquivo, Editar, Exibir, Ir e Ajuda, no botão no topo.",
            "id-ID": "File, Edit, Tampilan, Buka, dan Bantuan di kiri atas.",
            "ja-JP": "ファイル・編集・表示・移動・ヘルプを左上のボタンに。",
            "ko-KR": "파일, 편집, 보기, 이동, 도움말을 왼쪽 위 버튼에.",
            "hi-IN": "फ़ाइल, संपादन, देखें, जाएँ और सहायता ऊपर बाएँ बटन में।",
          },
          scene: { kind: "icon", icon: "panel" },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Dan juga", "ja-JP": "そのほか", "ko-KR": "그리고", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "Smaller changes in this version.", "es-ES": "Cambios más pequeños de esta versión.",
            "fr-FR": "Petits changements de cette version.", "de-DE": "Kleinere Änderungen dieser Version.",
            "it-IT": "Modifiche minori di questa versione.", "pt-BR": "Mudanças menores desta versão.",
            "id-ID": "Perubahan kecil di versi ini.", "ja-JP": "このバージョンの小さな変更。",
            "ko-KR": "이번 버전의 작은 변경 사항.", "hi-IN": "इस संस्करण के छोटे बदलाव।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "improved",
                text: {
                  "en-US": "Marking up an attached image saves over it",
                  "es-ES": "Anotar una imagen adjunta guarda sobre ella",
                  "fr-FR": "Annoter une image jointe l'enregistre sur place",
                  "de-DE": "Markierungen speichern über dem Anhang",
                  "it-IT": "Annotare un'immagine allegata la sovrascrive",
                  "pt-BR": "Anotar uma imagem anexada salva sobre ela",
                  "id-ID": "Menandai gambar lampiran menyimpan di atasnya",
                  "ja-JP": "添付画像への書き込みは上書き保存",
                  "ko-KR": "첨부 이미지에 그리면 그 위에 저장",
                  "hi-IN": "संलग्न इमेज पर निशान उसी पर सहेजे जाते हैं",
                },
              },
              {
                tag: "improved",
                text: {
                  "en-US": "Plugin themes only change the chat",
                  "es-ES": "Los temas de plugins solo cambian el chat",
                  "fr-FR": "Les thèmes de plugins ne changent que le chat",
                  "de-DE": "Plugin-Themes ändern nur den Chat",
                  "it-IT": "I temi dei plugin cambiano solo la chat",
                  "pt-BR": "Temas de plugins só mudam o chat",
                  "id-ID": "Tema plugin hanya mengubah obrolan",
                  "ja-JP": "プラグインのテーマはチャットだけに適用",
                  "ko-KR": "플러그인 테마는 채팅에만 적용",
                  "hi-IN": "प्लगइन थीम केवल चैट बदलती हैं",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.61",
    date: "November 26, 2026",
    added: [
      "The Files panel opens 3D models (glb, gltf, stl and obj) in a 3D view: drag or use the arrow keys to turn them, Shift with an arrow to move them, and see their triangles and size.",
      "Draw on an image before you send it: the image viewer has a pencil, arrows, shapes, numbered steps, colors and undo, and Add to message attaches the marked-up copy.",
      "The browser and the terminal can be minimized to a small card in a corner of the chat; drag it or use the arrow keys to move it, and open the panel again from it.",
      "Turn into a skill, in a session's menu, asks its agent to write what the session did as a skill you can use again.",
      "Settings › Nyxs Code › Appearance has Theme sound (rain, campfire or a soft ambience), Reduce motion, Keep popups on screen and Dynamic conversations, which keeps long chats smooth.",
      "Drag a queued message, or move it with the arrow keys, to change the order it goes in.",
      "Right-click a sidebar row to hide it in a More menu, and pin it back from there.",
    ],
    improved: [
      "A message the agent sends to another session shows Queued, Delivered, Read or Replied as it goes, and isn't delivered when two sessions answer each other in a loop or one sends too many.",
    ],
    fixed: [
      "With /goal, the agent replies in the language the goal is written in.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Draw on images", "es-ES": "Dibuja en imágenes", "fr-FR": "Dessine sur les images",
            "de-DE": "Auf Bilder zeichnen", "it-IT": "Disegna sulle immagini", "pt-BR": "Desenhe nas imagens",
            "id-ID": "Gambar di atas gambar", "ja-JP": "画像に書き込む", "ko-KR": "이미지에 그리기", "hi-IN": "इमेज पर बनाएँ",
          },
          desc: {
            "en-US": "Mark up a screenshot with arrows and notes, then send it.",
            "es-ES": "Marca una captura con flechas y notas, y luego envíala.",
            "fr-FR": "Annote une capture avec des flèches et des notes, puis envoie-la.",
            "de-DE": "Markiere einen Screenshot mit Pfeilen und Notizen und sende ihn.",
            "it-IT": "Segna uno screenshot con frecce e note, poi invialo.",
            "pt-BR": "Marque uma captura com setas e notas e depois envie.",
            "id-ID": "Tandai tangkapan layar dengan panah dan catatan, lalu kirim.",
            "ja-JP": "スクリーンショットに矢印やメモを描いて送信できます。",
            "ko-KR": "스크린샷에 화살표와 메모를 그려서 보내세요.",
            "hi-IN": "स्क्रीनशॉट पर तीर और नोट बनाएँ, फिर भेजें।",
          },
          scene: { kind: "icon", icon: "image" },
        },
        {
          title: {
            "en-US": "Minimize panels", "es-ES": "Minimiza los paneles", "fr-FR": "Réduis les panneaux",
            "de-DE": "Bereiche minimieren", "it-IT": "Riduci i pannelli", "pt-BR": "Minimize os painéis",
            "id-ID": "Kecilkan panel", "ja-JP": "パネルを最小化", "ko-KR": "패널 최소화", "hi-IN": "पैनल छोटा करें",
          },
          desc: {
            "en-US": "Send the browser or terminal to a card in a corner of the chat.",
            "es-ES": "Lleva el navegador o la terminal a una tarjeta en una esquina.",
            "fr-FR": "Envoie le navigateur ou le terminal dans une carte en coin.",
            "de-DE": "Browser oder Terminal als Karte in eine Ecke des Chats legen.",
            "it-IT": "Manda browser o terminale in una scheda in un angolo.",
            "pt-BR": "Leve o navegador ou o terminal a um cartão num canto.",
            "id-ID": "Pindahkan browser atau terminal ke kartu di pojok obrolan.",
            "ja-JP": "ブラウザーやターミナルをチャットの隅のカードにまとめます。",
            "ko-KR": "브라우저나 터미널을 채팅 구석의 카드로 보내요.",
            "hi-IN": "ब्राउज़र या टर्मिनल को चैट के कोने में कार्ड बनाएँ।",
          },
          scene: { kind: "icon", icon: "panel" },
        },
        {
          title: {
            "en-US": "3D models in Files", "es-ES": "Modelos 3D en Archivos", "fr-FR": "Modèles 3D dans Fichiers",
            "de-DE": "3D-Modelle in Dateien", "it-IT": "Modelli 3D in File", "pt-BR": "Modelos 3D em Arquivos",
            "id-ID": "Model 3D di File", "ja-JP": "ファイルで 3D 表示", "ko-KR": "파일에서 3D 모델", "hi-IN": "फ़ाइलों में 3D मॉडल",
          },
          desc: {
            "en-US": "Open glb, gltf, stl or obj files and turn them around.",
            "es-ES": "Abre archivos glb, gltf, stl u obj y gíralos.",
            "fr-FR": "Ouvre des fichiers glb, gltf, stl ou obj et fais-les tourner.",
            "de-DE": "Öffne glb-, gltf-, stl- oder obj-Dateien und dreh sie.",
            "it-IT": "Apri file glb, gltf, stl o obj e falli ruotare.",
            "pt-BR": "Abra arquivos glb, gltf, stl ou obj e gire-os.",
            "id-ID": "Buka file glb, gltf, stl, atau obj lalu putar.",
            "ja-JP": "glb・gltf・stl・obj を開いて回転できます。",
            "ko-KR": "glb, gltf, stl, obj 파일을 열어 돌려 보세요.",
            "hi-IN": "glb, gltf, stl या obj फ़ाइलें खोलें और घुमाएँ।",
          },
          scene: { kind: "icon", icon: "file" },
        },
        {
          title: {
            "en-US": "Turn into a skill", "es-ES": "Convierte en skill", "fr-FR": "Transforme en skill",
            "de-DE": "Als Skill speichern", "it-IT": "Trasforma in skill", "pt-BR": "Transforme em skill",
            "id-ID": "Jadikan skill", "ja-JP": "スキルにする", "ko-KR": "스킬로 만들기", "hi-IN": "स्किल बनाएँ",
          },
          desc: {
            "en-US": "From a session's menu: save what it did as a reusable skill.",
            "es-ES": "Desde el menú de la sesión: guarda lo hecho como skill.",
            "fr-FR": "Depuis le menu de la session : garde ce travail en skill.",
            "de-DE": "Im Sitzungsmenü: das Erledigte als Skill speichern.",
            "it-IT": "Dal menu della sessione: salva il lavoro come skill.",
            "pt-BR": "No menu da sessão: salve o que foi feito como skill.",
            "id-ID": "Dari menu sesi: simpan hasilnya sebagai skill.",
            "ja-JP": "セッションのメニューから、作業内容をスキルに保存。",
            "ko-KR": "세션 메뉴에서 한 일을 스킬로 저장해요.",
            "hi-IN": "सत्र मेनू से किया गया काम स्किल के रूप में सहेजें।",
          },
          scene: { kind: "icon", icon: "sparkles" },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Dan juga", "ja-JP": "そのほか", "ko-KR": "그리고", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "Smaller changes in this version.", "es-ES": "Cambios más pequeños de esta versión.",
            "fr-FR": "Petits changements de cette version.", "de-DE": "Kleinere Änderungen dieser Version.",
            "it-IT": "Modifiche minori di questa versione.", "pt-BR": "Mudanças menores desta versão.",
            "id-ID": "Perubahan kecil di versi ini.", "ja-JP": "このバージョンの小さな変更。",
            "ko-KR": "이번 버전의 작은 변경 사항.", "hi-IN": "इस संस्करण के छोटे बदलाव।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "new",
                text: {
                  "en-US": "Theme sound: rain, campfire or a soft ambience",
                  "es-ES": "Sonido del tema: lluvia, fogata o ambiente suave",
                  "fr-FR": "Son du thème : pluie, feu de camp ou ambiance",
                  "de-DE": "Theme-Klang: Regen, Lagerfeuer oder Ambiente",
                  "it-IT": "Suono del tema: pioggia, falò o atmosfera",
                  "pt-BR": "Som do tema: chuva, fogueira ou ambiente suave",
                  "id-ID": "Suara tema: hujan, api unggun, atau suasana",
                  "ja-JP": "テーマの環境音: 雨、焚き火など",
                  "ko-KR": "테마 사운드: 빗소리, 모닥불, 앰비언트",
                  "hi-IN": "थीम ध्वनि: बारिश, अलाव या हल्का माहौल",
                },
              },
              {
                tag: "new",
                text: {
                  "en-US": "Drag queued messages to change their order",
                  "es-ES": "Arrastra los mensajes en cola para reordenarlos",
                  "fr-FR": "Fais glisser les messages en attente pour les trier",
                  "de-DE": "Wartende Nachrichten per Ziehen umordnen",
                  "it-IT": "Trascina i messaggi in coda per riordinarli",
                  "pt-BR": "Arraste mensagens na fila para reordenar",
                  "id-ID": "Seret pesan antrean untuk mengubah urutan",
                  "ja-JP": "待機中のメッセージをドラッグで並べ替え",
                  "ko-KR": "대기 중인 메시지를 끌어서 순서 변경",
                  "hi-IN": "कतार के संदेश खींचकर क्रम बदलें",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.60",
    date: "November 25, 2026",
    added: [
      "Goal mode: type /goal and a condition, and the agent keeps working turn after turn until a check finds it met. A card above the message box shows the goal, its turns and the last check, and you can edit or clear it.",
      "Keyboard shortcuts can be changed: in the shortcuts list (Ctrl+/), click a pencil and press the new keys. Keys another shortcut uses ask before replacing it, reserved keys are refused, and Reset all brings the defaults back.",
      "Settings › Nyxs Code › Session worktrees shows how much space your sessions' worktrees take and removes the unused ones; sessions, conversations and branches stay.",
      "Archive inactive sessions in Settings › Nyxs Code archives sessions with no activity for 1 to 30 days. Sessions that are open, working or running something in the background are never archived.",
    ],
    improved: [
      "Tooltips and menus show the shortcut keys you chose.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Goal mode", "es-ES": "Modo objetivo", "fr-FR": "Mode objectif",
            "de-DE": "Zielmodus", "it-IT": "Modalità obiettivo", "pt-BR": "Modo objetivo",
            "id-ID": "Mode tujuan", "ja-JP": "目標モード", "ko-KR": "목표 모드", "hi-IN": "लक्ष्य मोड",
          },
          desc: {
            "en-US": "Type /goal and a condition: the agent keeps going until it's met.",
            "es-ES": "Escribe /goal y una condición: el agente sigue hasta cumplirla.",
            "fr-FR": "Tape /goal et une condition : l'agent continue jusqu'à l'atteindre.",
            "de-DE": "Tippe /goal und eine Bedingung: Der Agent macht weiter, bis sie erfüllt ist.",
            "it-IT": "Scrivi /goal e una condizione: l'agente va avanti finché non è raggiunta.",
            "pt-BR": "Digite /goal e uma condição: o agente continua até cumpri-la.",
            "id-ID": "Ketik /goal dan syaratnya: agen terus bekerja sampai tercapai.",
            "ja-JP": "/goal と条件を入力すると、達成するまでエージェントが続けます。",
            "ko-KR": "/goal과 조건을 입력하면 달성할 때까지 에이전트가 계속해요.",
            "hi-IN": "/goal और शर्त लिखें: पूरी होने तक एजेंट काम करता रहता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "code",
                label: {
                  "en-US": "2 tests fail", "es-ES": "Fallan 2 tests", "fr-FR": "2 tests échouent",
                  "de-DE": "2 Tests rot", "it-IT": "2 test falliti", "pt-BR": "2 testes falham",
                  "id-ID": "2 tes gagal", "ja-JP": "2 件失敗", "ko-KR": "테스트 2개 실패", "hi-IN": "2 टेस्ट फ़ेल",
                },
              },
              {
                pose: "think",
                label: {
                  "en-US": "Checking the goal…", "es-ES": "Comprobando…", "fr-FR": "Vérification…", "de-DE": "Prüfe das Ziel…",
                  "it-IT": "Verifica in corso…", "pt-BR": "Verificando…", "id-ID": "Memeriksa…", "ja-JP": "確認中…",
                  "ko-KR": "확인 중…", "hi-IN": "जाँच हो रही है…",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Goal met!", "es-ES": "¡Cumplido!", "fr-FR": "Objectif atteint", "de-DE": "Ziel erreicht!",
                  "it-IT": "Raggiunto!", "pt-BR": "Alcançado!", "id-ID": "Tercapai!", "ja-JP": "達成！",
                  "ko-KR": "달성!", "hi-IN": "लक्ष्य पूरा!",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Your own shortcuts", "es-ES": "Tus propios atajos", "fr-FR": "Tes raccourcis",
            "de-DE": "Eigene Tastenkürzel", "it-IT": "Le tue scorciatoie", "pt-BR": "Seus próprios atalhos",
            "id-ID": "Pintasanmu sendiri", "ja-JP": "ショートカットを変更", "ko-KR": "나만의 단축키", "hi-IN": "अपने शॉर्टकट",
          },
          desc: {
            "en-US": "Press Ctrl+/, click a pencil and press the new keys.",
            "es-ES": "Pulsa Ctrl+/, toca un lápiz y pulsa las teclas nuevas.",
            "fr-FR": "Appuie sur Ctrl+/, clique un crayon et tape les nouvelles touches.",
            "de-DE": "Drücke Strg+/, klick auf einen Stift und drück die neuen Tasten.",
            "it-IT": "Premi Ctrl+/, clicca una matita e premi i nuovi tasti.",
            "pt-BR": "Aperte Ctrl+/, clique num lápis e aperte as novas teclas.",
            "id-ID": "Tekan Ctrl+/, klik pensil, lalu tekan tombol barunya.",
            "ja-JP": "Ctrl+/ を押し、鉛筆を選んで新しいキーを押すだけ。",
            "ko-KR": "Ctrl+/를 누르고 연필을 클릭한 뒤 새 키를 누르세요.",
            "hi-IN": "Ctrl+/ दबाएँ, पेंसिल पर क्लिक करें और नई कुंजियाँ दबाएँ।",
          },
          scene: { kind: "icon", icon: "keyboard" },
        },
        {
          title: {
            "en-US": "Free up worktrees", "es-ES": "Libera worktrees", "fr-FR": "Libère les worktrees",
            "de-DE": "Worktrees aufräumen", "it-IT": "Libera i worktree", "pt-BR": "Libere worktrees",
            "id-ID": "Bersihkan worktree", "ja-JP": "ワークツリーを整理", "ko-KR": "워크트리 정리", "hi-IN": "वर्कट्री साफ़ करें",
          },
          desc: {
            "en-US": "See their size in Settings and remove the unused ones. Branches stay.",
            "es-ES": "Mira su tamaño en Ajustes y quita los que no uses. Las ramas se quedan.",
            "fr-FR": "Vois leur taille dans les Paramètres et retire les inutiles. Les branches restent.",
            "de-DE": "Größe in den Einstellungen sehen, unbenutzte entfernen. Branches bleiben.",
            "it-IT": "Vedi quanto occupano nelle Impostazioni e togli quelli inutili. I branch restano.",
            "pt-BR": "Veja o tamanho nos Ajustes e remova os sem uso. Os branches ficam.",
            "id-ID": "Lihat ukurannya di Pengaturan dan hapus yang tak dipakai. Branch tetap ada.",
            "ja-JP": "設定でサイズを確認し、使わないものを削除。ブランチは残ります。",
            "ko-KR": "설정에서 크기를 보고 안 쓰는 것을 제거해요. 브랜치는 남아요.",
            "hi-IN": "सेटिंग्स में आकार देखें, बेकार वाले हटाएँ। ब्रांच बनी रहती हैं।",
          },
          scene: { kind: "icon", icon: "folder" },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Dan juga", "ja-JP": "そのほか", "ko-KR": "그리고", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "Smaller changes in this version.", "es-ES": "Cambios más pequeños de esta versión.",
            "fr-FR": "Petits changements de cette version.", "de-DE": "Kleinere Änderungen dieser Version.",
            "it-IT": "Modifiche minori di questa versione.", "pt-BR": "Mudanças menores desta versão.",
            "id-ID": "Perubahan kecil di versi ini.", "ja-JP": "このバージョンの小さな変更。",
            "ko-KR": "이번 버전의 작은 변경 사항.", "hi-IN": "इस संस्करण के छोटे बदलाव।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "new",
                text: {
                  "en-US": "Sessions inactive for 1 to 30 days can archive themselves",
                  "es-ES": "Las sesiones inactivas de 1 a 30 días pueden archivarse solas",
                  "fr-FR": "Les sessions inactives 1 à 30 jours peuvent s'archiver seules",
                  "de-DE": "Sitzungen, 1 bis 30 Tage inaktiv, archivieren sich selbst",
                  "it-IT": "Le sessioni inattive da 1 a 30 giorni si archiviano da sole",
                  "pt-BR": "Sessões inativas de 1 a 30 dias podem se arquivar sozinhas",
                  "id-ID": "Sesi yang diam 1 sampai 30 hari bisa terarsip sendiri",
                  "ja-JP": "1〜30 日使わないセッションを自動でアーカイブ",
                  "ko-KR": "1~30일 동안 쓰지 않은 세션을 자동 보관",
                  "hi-IN": "1 से 30 दिन निष्क्रिय सत्र अपने-आप संग्रहित",
                },
              },
              {
                tag: "improved",
                text: {
                  "en-US": "Tooltips show the shortcut keys you chose",
                  "es-ES": "Los tooltips muestran las teclas que elegiste",
                  "fr-FR": "Les infobulles montrent les touches choisies",
                  "de-DE": "Tooltips zeigen deine gewählten Tasten",
                  "it-IT": "I suggerimenti mostrano i tasti che hai scelto",
                  "pt-BR": "As dicas mostram as teclas que você escolheu",
                  "id-ID": "Tooltip menampilkan tombol pilihanmu",
                  "ja-JP": "ツールチップに選んだキーを表示",
                  "ko-KR": "툴팁에 고른 단축키가 표시돼요",
                  "hi-IN": "टूलटिप में आपकी चुनी कुंजियाँ दिखती हैं",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.59",
    date: "November 24, 2026",
    added: [
      "A redesigned Plugins page with Plugins and Connectors tabs, and a Directory to browse and install connectors, plugins and skills.",
      "28 new connectors with their logos, including Atlassian, Canva, Supabase, Zapier, Context7, Airtable, Dropbox, PayPal, Neon and Netlify.",
      "A Discover view for connectors with featured, popular and trending lists, categories and a page for each connector.",
      "Add a plugin marketplace from a GitHub repository or Git URL, or upload a local plugin folder; each plugin's menu can check for updates.",
      "A new Scheduled page with your tasks, eight ready-made templates and a New scheduled task dialog; a task can run on several schedules with its own model and permission mode.",
      "In a new session's folder menu, pick the branch: the folder switches to it, or with Worktree on the session starts from it. Uncommitted changes can be stashed, committed as WIP or discarded first.",
      "Ctrl+B, or Run in background on the reply, moves a running command to the background so the agent can carry on; a command that reaches its time limit moves there instead of being stopped.",
      "A Monitor tool lets the agent watch a command, like a log, and react to the new lines it prints.",
      "The built-in browser can import cookies from Firefox, and on macOS from Chrome, Edge and Brave, so your sites open signed in.",
      "The browser's servers menu opens your dev server's logs in a panel under the page.",
      "Settings › General has Enter starts a new line, and ↑ in an empty message box brings back your earlier messages.",
      "A command the agent runs is stopped if it uses more than twice your computer's memory, with a note to allow it for the session.",
      "Index now and Stop indexing in Settings › Privacy turn semantic search on or off for the open project at any time.",
    ],
    improved: [
      "Schedules are picked as Hourly, Daily, Weekdays, Weekly or Monthly at a time, instead of typing a cron expression.",
      "The sidebar reads Scheduled, Artifacts and Plugins, and Search is a plain row like the others.",
      "Over a theme's scene, the chat column is frosted so the text stays easy to read.",
      "Plugins show gray icons that hint at what each one does.",
    ],
    fixed: [
      "The semantic search consent dialog no longer opens behind Settings, and answering Not now still lets you index the project later.",
      "Updating a plugin no longer turns it back on if you had turned it off.",
      "Closing the browser panel or giving the agent the computer no longer leaves a web page showing over the chat or past the window.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Plugins & connectors", "es-ES": "Plugins y conectores", "fr-FR": "Plugins et connecteurs",
            "de-DE": "Plugins & Konnektoren", "it-IT": "Plugin e connettori", "pt-BR": "Plugins e conectores",
            "id-ID": "Plugin & konektor", "ja-JP": "プラグインとコネクタ", "ko-KR": "플러그인과 커넥터", "hi-IN": "प्लगइन और कनेक्टर",
          },
          desc: {
            "en-US": "A new Plugins page with a directory, 28 new connectors and marketplaces.",
            "es-ES": "Nueva página de Plugins con directorio, 28 conectores nuevos y marketplaces.",
            "fr-FR": "Nouvelle page Plugins avec annuaire, 28 nouveaux connecteurs et marketplaces.",
            "de-DE": "Neue Plugins-Seite mit Verzeichnis, 28 neuen Konnektoren und Marktplätzen.",
            "it-IT": "Nuova pagina Plugin con directory, 28 nuovi connettori e marketplace.",
            "pt-BR": "Nova página de Plugins com diretório, 28 conectores novos e marketplaces.",
            "id-ID": "Halaman Plugin baru dengan direktori, 28 konektor baru, dan marketplace.",
            "ja-JP": "ディレクトリ付きの新しいプラグインページ。新コネクタ28種とマーケットプレイス。",
            "ko-KR": "디렉터리가 있는 새 플러그인 페이지, 새 커넥터 28개와 마켓플레이스.",
            "hi-IN": "डायरेक्टरी वाला नया प्लगइन पेज, 28 नए कनेक्टर और मार्केटप्लेस।",
          },
          scene: { kind: "icon", icon: "layers" },
        },
        {
          title: {
            "en-US": "Scheduled tasks", "es-ES": "Tareas programadas", "fr-FR": "Tâches planifiées",
            "de-DE": "Geplante Aufgaben", "it-IT": "Attività pianificate", "pt-BR": "Tarefas agendadas",
            "id-ID": "Tugas terjadwal", "ja-JP": "スケジュールタスク", "ko-KR": "예약 작업", "hi-IN": "शेड्यूल किए गए काम",
          },
          desc: {
            "en-US": "Start from 8 templates and pick Hourly, Daily or Weekly, no cron needed.",
            "es-ES": "Empieza con 8 plantillas y elige cada hora, a diario o semanal, sin cron.",
            "fr-FR": "Pars de 8 modèles et choisis horaire, quotidien ou hebdo, sans cron.",
            "de-DE": "Mit 8 Vorlagen starten, stündlich, täglich oder wöchentlich, ohne Cron.",
            "it-IT": "Parti da 8 modelli e scegli ogni ora, giorno o settimana, senza cron.",
            "pt-BR": "Comece com 8 modelos e escolha a cada hora, diário ou semanal, sem cron.",
            "id-ID": "Mulai dari 8 templat, pilih per jam, harian, atau mingguan, tanpa cron.",
            "ja-JP": "8つのテンプレートから始め、毎時・毎日・毎週を選ぶだけ。cron は不要。",
            "ko-KR": "템플릿 8개로 시작해 매시간, 매일, 매주 중에 고르세요. cron은 필요 없어요.",
            "hi-IN": "8 टेम्पलेट से शुरू करें, हर घंटे, रोज़ या हर हफ़्ते चुनें, cron नहीं।",
          },
          scene: { kind: "icon", icon: "refresh" },
        },
        {
          title: {
            "en-US": "Ctrl+B: run in background", "es-ES": "Ctrl+B: a segundo plano", "fr-FR": "Ctrl+B : en arrière-plan",
            "de-DE": "Strg+B: im Hintergrund", "it-IT": "Ctrl+B: in background", "pt-BR": "Ctrl+B: segundo plano",
            "id-ID": "Ctrl+B: latar belakang", "ja-JP": "Ctrl+B でバックグラウンドへ", "ko-KR": "Ctrl+B로 백그라운드 실행", "hi-IN": "Ctrl+B: बैकग्राउंड में",
          },
          desc: {
            "en-US": "A long command keeps running in the background while the agent carries on.",
            "es-ES": "Un comando largo sigue en segundo plano mientras el agente continúa.",
            "fr-FR": "Une longue commande continue en arrière-plan pendant que l'agent avance.",
            "de-DE": "Ein langer Befehl läuft im Hintergrund weiter, der Agent macht weiter.",
            "it-IT": "Un comando lungo continua in background mentre l'agente va avanti.",
            "pt-BR": "Um comando longo continua em segundo plano enquanto o agente segue.",
            "id-ID": "Perintah panjang tetap berjalan di latar belakang, agen terus bekerja.",
            "ja-JP": "長いコマンドはバックグラウンドで続き、エージェントは作業を続けます。",
            "ko-KR": "긴 명령은 백그라운드에서 계속되고 에이전트는 작업을 이어가요.",
            "hi-IN": "लंबी कमांड बैकग्राउंड में चलती रहती है, एजेंट आगे काम करता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "code",
                label: {
                  "en-US": "Running the build…", "es-ES": "Compilando…", "fr-FR": "Compilation…", "de-DE": "Baut…",
                  "it-IT": "Compilazione…", "pt-BR": "Compilando…", "id-ID": "Membangun…", "ja-JP": "ビルド中…",
                  "ko-KR": "빌드 중…", "hi-IN": "बिल्ड हो रहा है…",
                },
              },
              {
                pose: "rest",
                label: {
                  "en-US": "In the background", "es-ES": "En segundo plano", "fr-FR": "En arrière-plan", "de-DE": "Im Hintergrund",
                  "it-IT": "In background", "pt-BR": "Em segundo plano", "id-ID": "Di latar belakang", "ja-JP": "裏で実行中",
                  "ko-KR": "백그라운드로", "hi-IN": "बैकग्राउंड में",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Pick a branch to start on", "es-ES": "Elige la rama al empezar", "fr-FR": "Choisis ta branche",
            "de-DE": "Branch zum Start wählen", "it-IT": "Scegli il branch", "pt-BR": "Escolha o branch inicial",
            "id-ID": "Pilih branch awal", "ja-JP": "開始するブランチを選択", "ko-KR": "시작할 브랜치 선택", "hi-IN": "शुरुआती ब्रांच चुनें",
          },
          desc: {
            "en-US": "In the folder menu: switch the branch, or start a worktree from it.",
            "es-ES": "En el menú de carpeta: cambia la rama o empieza un worktree desde ella.",
            "fr-FR": "Dans le menu du dossier : change de branche ou crée un worktree depuis elle.",
            "de-DE": "Im Ordnermenü: Branch wechseln oder einen Worktree davon starten.",
            "it-IT": "Nel menu della cartella: cambia branch o avvia un worktree da lì.",
            "pt-BR": "No menu da pasta: troque de branch ou comece um worktree a partir dele.",
            "id-ID": "Di menu folder: ganti branch atau mulai worktree darinya.",
            "ja-JP": "フォルダメニューでブランチを切り替えたり、そこから worktree を作成。",
            "ko-KR": "폴더 메뉴에서 브랜치를 바꾸거나 그 브랜치로 worktree를 시작해요.",
            "hi-IN": "फ़ोल्डर मेनू में ब्रांच बदलें या उससे worktree शुरू करें।",
          },
          scene: { kind: "icon", icon: "git" },
        },
        {
          title: {
            "en-US": "Import your cookies", "es-ES": "Importa tus cookies", "fr-FR": "Importe tes cookies",
            "de-DE": "Cookies importieren", "it-IT": "Importa i tuoi cookie", "pt-BR": "Importe seus cookies",
            "id-ID": "Impor cookie Anda", "ja-JP": "Cookie をインポート", "ko-KR": "쿠키 가져오기", "hi-IN": "अपनी कुकी इंपोर्ट करें",
          },
          desc: {
            "en-US": "Bring your sites' sign-ins from Firefox (or Chrome, Edge, Brave on Mac).",
            "es-ES": "Trae las sesiones de tus sitios desde Firefox (o Chrome, Edge y Brave en Mac).",
            "fr-FR": "Récupère tes connexions depuis Firefox (ou Chrome, Edge, Brave sur Mac).",
            "de-DE": "Übernimm Anmeldungen aus Firefox (oder Chrome, Edge, Brave am Mac).",
            "it-IT": "Porta gli accessi dei siti da Firefox (o Chrome, Edge, Brave su Mac).",
            "pt-BR": "Traga os logins dos sites do Firefox (ou Chrome, Edge, Brave no Mac).",
            "id-ID": "Bawa login situs dari Firefox (atau Chrome, Edge, Brave di Mac).",
            "ja-JP": "Firefox(Mac では Chrome・Edge・Brave も)からサイトのログインを取り込み。",
            "ko-KR": "Firefox(Mac은 Chrome, Edge, Brave도)에서 사이트 로그인을 가져와요.",
            "hi-IN": "Firefox (Mac पर Chrome, Edge, Brave भी) से साइटों का साइन इन लाएँ।",
          },
          scene: { kind: "icon", icon: "globe" },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "And more in this version.", "es-ES": "Y más en esta versión.", "fr-FR": "Et plus dans cette version.",
            "de-DE": "Und mehr in dieser Version.", "it-IT": "E altro in questa versione.", "pt-BR": "E mais nesta versão.",
            "id-ID": "Dan lainnya di versi ini.", "ja-JP": "このバージョンのその他の変更。", "ko-KR": "이번 버전의 다른 변경 사항.", "hi-IN": "इस संस्करण में और भी।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "new",
                text: {
                  "en-US": "Dev server logs open under the browser's page.",
                  "es-ES": "Los logs del servidor se abren bajo la página del navegador.",
                  "fr-FR": "Les logs du serveur s'ouvrent sous la page du navigateur.",
                  "de-DE": "Dev-Server-Logs öffnen sich unter der Browserseite.",
                  "it-IT": "I log del server si aprono sotto la pagina del browser.",
                  "pt-BR": "Os logs do servidor abrem abaixo da página do navegador.",
                  "id-ID": "Log server dev terbuka di bawah halaman browser.",
                  "ja-JP": "開発サーバーのログをブラウザの下に表示できます。",
                  "ko-KR": "개발 서버 로그가 브라우저 페이지 아래에 열려요.",
                  "hi-IN": "डेव सर्वर लॉग ब्राउज़र पेज के नीचे खुलते हैं।",
                },
              },
              {
                tag: "new",
                text: {
                  "en-US": "↑ in an empty box brings back your earlier messages.",
                  "es-ES": "↑ en el cuadro vacío trae tus mensajes anteriores.",
                  "fr-FR": "↑ dans la zone vide rappelle tes messages précédents.",
                  "de-DE": "↑ im leeren Feld holt frühere Nachrichten zurück.",
                  "it-IT": "↑ nella casella vuota richiama i messaggi precedenti.",
                  "pt-BR": "↑ na caixa vazia traz suas mensagens anteriores.",
                  "id-ID": "↑ di kotak kosong memunculkan pesan sebelumnya.",
                  "ja-JP": "空の入力欄で ↑ を押すと前のメッセージを呼び出せます。",
                  "ko-KR": "빈 입력창에서 ↑를 누르면 이전 메시지를 불러와요.",
                  "hi-IN": "खाली बॉक्स में ↑ दबाकर पिछले संदेश वापस लाएँ।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.58",
    date: "November 15, 2026",
    added: [
      "The account menu has a Learn more submenu with the docs, quickstart, keyboard shortcuts, blog and GitHub, opened in your language.",
    ],
    improved: [
      "When dictation fails, the message box says why: no microphone access, not signed in, or nothing heard.",
      "A theme with a scene now frosts menus, dropdowns and popovers too, not only the title bar and the sidebar.",
      "Design mockups the agent shows in chat look like the finished result, with your product's real colors, fonts and content.",
      "The sign-in screen shows the real error when signing in fails.",
    ],
    fixed: [
      "The video player and the previews load on macOS.",
      "Switching sessions no longer flashes the app's own colors or drops a theme's scene for a moment.",
      "With the built-in browser open, computer use shrinks Nyxs to the corner again and the quick-launch window hands its prompt over.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Dictation tells you why", "es-ES": "El dictado te dice por qué", "fr-FR": "La dictée dit pourquoi",
            "de-DE": "Diktat nennt den Grund", "it-IT": "La dettatura dice perché", "pt-BR": "O ditado diz o motivo",
            "id-ID": "Dikte kini beri alasan", "ja-JP": "音声入力が理由を表示", "ko-KR": "음성 입력이 이유를 알려줘요", "hi-IN": "डिक्टेशन अब वजह बताता है",
          },
          desc: {
            "en-US": "No mic, signed out or nothing heard: the message box now says so.",
            "es-ES": "Sin micrófono, sin sesión o sin oírte: el cuadro de mensaje te lo dice.",
            "fr-FR": "Pas de micro, pas connecté ou rien entendu : la zone de message le dit.",
            "de-DE": "Kein Mikro, abgemeldet oder nichts gehört: Das Eingabefeld sagt es.",
            "it-IT": "Niente microfono, accesso o voce: la casella del messaggio lo dice.",
            "pt-BR": "Sem microfone, sem login ou sem ouvir nada: a caixa de mensagem avisa.",
            "id-ID": "Tanpa mikrofon, belum masuk, atau tak terdengar: kotak pesan memberi tahu.",
            "ja-JP": "マイクがない、未サインイン、聞き取れないときは入力欄に表示されます。",
            "ko-KR": "마이크가 없거나 로그인하지 않았거나 못 들었으면 입력창에 알려줘요.",
            "hi-IN": "माइक न हो, साइन इन न हो या कुछ सुनाई न दे, तो मैसेज बॉक्स बताता है।",
          },
          scene: {
            kind: "reply",
            quote: {
              "en-US": "Fix the pay button on mobile", "es-ES": "Arregla el botón de pago en móvil", "fr-FR": "Répare le bouton payer sur mobile",
              "de-DE": "Repariere den Bezahlknopf mobil", "it-IT": "Sistema il tasto paga su mobile", "pt-BR": "Arrume o botão de pagar no app",
              "id-ID": "Perbaiki tombol bayar di ponsel", "ja-JP": "モバイルの支払いボタンを直して", "ko-KR": "모바일 결제 버튼 고쳐 줘", "hi-IN": "मोबाइल पर पे बटन ठीक करो",
            },
            voice: true,
          },
        },
        {
          title: {
            "en-US": "Frosted menus in themes", "es-ES": "Menús de cristal en temas", "fr-FR": "Menus en verre dépoli",
            "de-DE": "Menüs aus Milchglas", "it-IT": "Menu in vetro smerigliato", "pt-BR": "Menus de vidro fosco",
            "id-ID": "Menu kaca buram di tema", "ja-JP": "メニューもすりガラスに", "ko-KR": "테마 메뉴도 반투명 유리로", "hi-IN": "थीम में कांच जैसे मेनू",
          },
          desc: {
            "en-US": "Themes with a scene now frost menus and dropdowns too, not only the sidebar.",
            "es-ES": "Los temas con escena difuminan también menús y desplegables, no solo la barra lateral.",
            "fr-FR": "Les thèmes avec décor givrent aussi menus et listes, pas seulement la barre latérale.",
            "de-DE": "Themes mit Szene legen Milchglas auch über Menüs, nicht nur die Seitenleiste.",
            "it-IT": "I temi con scena smerigliano anche menu e tendine, non solo la barra laterale.",
            "pt-BR": "Temas com cena deixam menus e listas foscos também, não só a barra lateral.",
            "id-ID": "Tema dengan latar kini juga memburamkan menu dan dropdown, bukan cuma sidebar.",
            "ja-JP": "背景のあるテーマで、サイドバーだけでなくメニューもすりガラスになります。",
            "ko-KR": "배경이 있는 테마에서 사이드바뿐 아니라 메뉴도 반투명해져요.",
            "hi-IN": "सीन वाली थीम में अब मेनू भी कांच जैसे धुंधले दिखते हैं।",
          },
          scene: { kind: "icon", icon: "palette" },
        },
        {
          title: {
            "en-US": "Help one click away", "es-ES": "Ayuda a un clic", "fr-FR": "L'aide en un clic",
            "de-DE": "Hilfe mit einem Klick", "it-IT": "Guide a portata di clic", "pt-BR": "Ajuda a um clique",
            "id-ID": "Bantuan sekali klik", "ja-JP": "ヘルプにすぐアクセス", "ko-KR": "도움말을 한 번에", "hi-IN": "मदद बस एक क्लिक पर",
          },
          desc: {
            "en-US": "The account menu links to the docs, shortcuts, blog and GitHub, in your language.",
            "es-ES": "El menú de tu cuenta enlaza a la documentación, atajos, blog y GitHub, en tu idioma.",
            "fr-FR": "Le menu du compte mène à la doc, aux raccourcis, au blog et à GitHub, dans ta langue.",
            "de-DE": "Das Kontomenü führt zu Doku, Shortcuts, Blog und GitHub, in deiner Sprache.",
            "it-IT": "Il menu dell'account porta a guide, scorciatoie, blog e GitHub, nella tua lingua.",
            "pt-BR": "O menu da conta leva à documentação, atalhos, blog e GitHub, no seu idioma.",
            "id-ID": "Menu akun kini menautkan dokumentasi, pintasan, blog, dan GitHub dalam bahasamu.",
            "ja-JP": "アカウントメニューから、ドキュメント、ショートカット、ブログ、GitHubへ。",
            "ko-KR": "계정 메뉴에서 문서, 단축키, 블로그, GitHub로 바로 갈 수 있어요.",
            "hi-IN": "अकाउंट मेनू से डॉक्स, शॉर्टकट, ब्लॉग और GitHub आपकी भाषा में खुलते हैं।",
          },
          scene: { kind: "icon", icon: "globe" },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "2 more fixes in this version.", "es-ES": "2 arreglos más en esta versión.", "fr-FR": "2 autres corrections dans cette version.",
            "de-DE": "2 weitere Korrekturen in dieser Version.", "it-IT": "Altre 2 correzioni in questa versione.", "pt-BR": "Mais 2 correções nesta versão.",
            "id-ID": "2 perbaikan lain di versi ini.", "ja-JP": "このバージョンのその他の修正2つ。", "ko-KR": "이번 버전의 다른 수정 사항 2가지.", "hi-IN": "इस संस्करण में 2 और सुधार।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "fixed",
                text: {
                  "en-US": "The video player and previews now load on macOS.",
                  "es-ES": "El reproductor de vídeo y las vistas previas cargan en macOS.",
                  "fr-FR": "Le lecteur vidéo et les aperçus se chargent sur macOS.",
                  "de-DE": "Videoplayer und Vorschauen laden jetzt auch auf macOS.",
                  "it-IT": "Il player video e le anteprime si caricano su macOS.",
                  "pt-BR": "O player de vídeo e as prévias carregam no macOS.",
                  "id-ID": "Pemutar video dan pratinjau kini termuat di macOS.",
                  "ja-JP": "macOSで動画プレーヤーとプレビューが表示されます。",
                  "ko-KR": "macOS에서 동영상 플레이어와 미리보기가 열려요.",
                  "hi-IN": "macOS पर वीडियो प्लेयर और प्रीव्यू अब खुलते हैं।",
                },
              },
              {
                tag: "fixed",
                text: {
                  "en-US": "Switching sessions no longer makes the theme flicker.",
                  "es-ES": "Cambiar de sesión ya no hace parpadear el tema.",
                  "fr-FR": "Changer de session ne fait plus clignoter le thème.",
                  "de-DE": "Beim Sitzungswechsel flackert das Theme nicht mehr.",
                  "it-IT": "Cambiare sessione non fa più lampeggiare il tema.",
                  "pt-BR": "Trocar de sessão não faz mais o tema piscar.",
                  "id-ID": "Berpindah sesi tak lagi membuat tema berkedip.",
                  "ja-JP": "セッション切り替えでテーマがちらつきません。",
                  "ko-KR": "세션을 바꿔도 테마가 깜빡이지 않아요.",
                  "hi-IN": "सत्र बदलने पर थीम अब नहीं झिलमिलाती।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.57",
    date: "November 14, 2026",
    added: [
      "Nyxs is open source under the MIT license: the code, the issues and the releases are at github.com/nyxs-code/nyxs-code.",
      "Each session in Recents has a menu: pin it, mark it unread, group it in sections, move it to another project, copy it as Markdown or for another model, schedule a task from it, or select several to archive or delete.",
    ],
    improved: [
      "A cloned project's Claude Code settings (hooks, allow rules, environment variables) and its MCP servers stay off until you trust the folder, as Nyxs' own project settings already did.",
      "A theme changed in one session now updates in the other open sessions.",
      "Clicking a path to a program in the chat no longer runs it, and network paths in a reply are never looked up.",
      "Plugin and skill catalogs are downloaded with their certificates checked.",
      "The installer shows Nyxs Code as the publisher.",
    ],
    fixed: [
      "Moving or deleting a video project no longer fails on Windows while its player is running.",
      "Several agents starting at once no longer fail to create their worktrees.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Nyxs is open source", "es-ES": "Nyxs es de código abierto", "fr-FR": "Nyxs devient open source",
            "de-DE": "Nyxs ist Open Source", "it-IT": "Nyxs è open source", "pt-BR": "Nyxs é código aberto",
            "id-ID": "Nyxs kini open source", "ja-JP": "Nyxsがオープンソースに", "ko-KR": "Nyxs가 오픈 소스가 됐어요", "hi-IN": "Nyxs अब ओपन सोर्स है",
          },
          desc: {
            "en-US": "The code is on GitHub under the MIT license: read it, build it or send a change.",
            "es-ES": "El código está en GitHub con licencia MIT: léelo, compílalo o propón cambios.",
            "fr-FR": "Le code est sur GitHub sous licence MIT : lis-le, compile-le ou propose un changement.",
            "de-DE": "Der Code ist auf GitHub (MIT-Lizenz): lesen, bauen, mitmachen.",
            "it-IT": "Il codice è su GitHub con licenza MIT: leggilo, compilalo o proponi modifiche.",
            "pt-BR": "O código está no GitHub com licença MIT: leia, compile ou sugira mudanças.",
            "id-ID": "Kodenya ada di GitHub dengan lisensi MIT: baca, build, atau kirim perubahan.",
            "ja-JP": "コードはMITライセンスでGitHubに公開。読む、ビルドする、変更を送るのも自由です。",
            "ko-KR": "코드는 MIT 라이선스로 GitHub에 있어요. 읽고, 빌드하고, 변경을 보낼 수 있어요.",
            "hi-IN": "कोड MIT लाइसेंस के साथ GitHub पर है: पढ़ें, बिल्ड करें या बदलाव भेजें।",
          },
          scene: {
            kind: "terminal",
            lines: [
              { kind: "cmd", text: "git clone …/nyxs-code" },
              { kind: "out", text: "Cloning into 'nyxs-code'..." },
              { kind: "ok", text: "MIT License" },
            ],
          },
        },
        {
          title: {
            "en-US": "A menu for each session", "es-ES": "Un menú para cada sesión", "fr-FR": "Un menu par session",
            "de-DE": "Ein Menü pro Sitzung", "it-IT": "Un menu per ogni sessione", "pt-BR": "Um menu para cada sessão",
            "id-ID": "Menu untuk tiap sesi", "ja-JP": "セッションごとのメニュー", "ko-KR": "세션마다 메뉴가 생겼어요", "hi-IN": "हर सत्र का अपना मेनू",
          },
          desc: {
            "en-US": "Pin sessions, group them in sections, move them to another project or copy them.",
            "es-ES": "Fija sesiones, agrúpalas en secciones, muévelas a otro proyecto o cópialas.",
            "fr-FR": "Épingle, range en sections, déplace vers un autre projet ou copie tes sessions.",
            "de-DE": "Sitzungen anheften, in Abschnitte sortieren, verschieben oder kopieren.",
            "it-IT": "Fissa le sessioni, raggruppale in sezioni, spostale in un altro progetto o copiale.",
            "pt-BR": "Fixe sessões, agrupe em seções, mova para outro projeto ou copie.",
            "id-ID": "Sematkan sesi, kelompokkan dalam bagian, pindahkan ke proyek lain, atau salin.",
            "ja-JP": "セッションを固定、セクションに整理、別のプロジェクトへ移動、コピーもできます。",
            "ko-KR": "세션을 고정하고, 섹션으로 묶고, 다른 프로젝트로 옮기거나 복사할 수 있어요.",
            "hi-IN": "सत्र पिन करें, सेक्शन में रखें, दूसरे प्रोजेक्ट में ले जाएँ या कॉपी करें।",
          },
          scene: { kind: "icon", icon: "layers" },
        },
        {
          title: {
            "en-US": "Safer cloned projects", "es-ES": "Proyectos ajenos, seguros", "fr-FR": "Projets clonés plus sûrs",
            "de-DE": "Sicher bei fremden Repos", "it-IT": "Progetti clonati sicuri", "pt-BR": "Projetos clonados seguros",
            "id-ID": "Repo kloningan lebih aman", "ja-JP": "クローンした作業も安全に", "ko-KR": "복제한 프로젝트도 안전하게", "hi-IN": "क्लोन प्रोजेक्ट अब सुरक्षित",
          },
          desc: {
            "en-US": "A repo's hooks, MCP servers and allow rules don't run until you trust its folder.",
            "es-ES": "Los hooks, servidores MCP y reglas de un repo no se aplican hasta que confíes en él.",
            "fr-FR": "Les hooks, serveurs MCP et règles d'un dépôt attendent que tu lui fasses confiance.",
            "de-DE": "Hooks, MCP-Server und Regeln eines Repos greifen erst, wenn du ihm vertraust.",
            "it-IT": "Hook, server MCP e regole di un repo partono solo quando ti fidi della cartella.",
            "pt-BR": "Hooks, servidores MCP e regras de um repo só valem depois que você confiar nele.",
            "id-ID": "Hook, server MCP, dan aturan repo baru berjalan setelah kamu memercayai foldernya.",
            "ja-JP": "リポジトリのフック、MCPサーバー、許可ルールは、信頼するまで動きません。",
            "ko-KR": "저장소의 훅, MCP 서버, 허용 규칙은 폴더를 신뢰하기 전까지 실행되지 않아요.",
            "hi-IN": "रिपो के हुक, MCP सर्वर और नियम तभी चलते हैं जब आप फ़ोल्डर पर भरोसा करें।",
          },
          scene: { kind: "icon", icon: "shield" },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "2 more changes in this version.", "es-ES": "2 cambios más en esta versión.", "fr-FR": "2 autres changements dans cette version.",
            "de-DE": "2 weitere Änderungen in dieser Version.", "it-IT": "Altre 2 novità in questa versione.", "pt-BR": "Mais 2 mudanças nesta versão.",
            "id-ID": "2 perubahan lain di versi ini.", "ja-JP": "このバージョンのその他の変更2つ。", "ko-KR": "이번 버전의 다른 변경 사항 2가지.", "hi-IN": "इस संस्करण में 2 और बदलाव।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "improved",
                text: {
                  "en-US": "A theme changed in one session now updates in the others.",
                  "es-ES": "Un tema cambiado en una sesión se actualiza en las demás.",
                  "fr-FR": "Un thème changé dans une session s'applique aux autres.",
                  "de-DE": "Ein geändertes Theme gilt sofort auch in anderen Sitzungen.",
                  "it-IT": "Un tema cambiato in una sessione si aggiorna nelle altre.",
                  "pt-BR": "Um tema mudado numa sessão agora atualiza nas outras.",
                  "id-ID": "Tema yang diubah di satu sesi kini ikut berubah di sesi lain.",
                  "ja-JP": "変えたテーマがほかのセッションにも反映されます。",
                  "ko-KR": "한 세션에서 바꾼 테마가 다른 세션에도 바로 적용돼요.",
                  "hi-IN": "एक सत्र में बदली थीम अब बाकी सत्रों में भी दिखती है।",
                },
              },
              {
                tag: "fixed",
                text: {
                  "en-US": "Moving or deleting a video project no longer fails on Windows.",
                  "es-ES": "Mover o borrar un proyecto de vídeo ya no falla en Windows.",
                  "fr-FR": "Supprimer ou renommer un projet vidéo marche sous Windows.",
                  "de-DE": "Videoprojekte lassen sich unter Windows wieder löschen.",
                  "it-IT": "Eliminare un progetto video ora funziona anche su Windows.",
                  "pt-BR": "Mover ou apagar um projeto de vídeo não falha mais no Windows.",
                  "id-ID": "Memindah atau menghapus proyek video tak lagi gagal di Windows.",
                  "ja-JP": "Windowsで動画プロジェクトの移動や削除が失敗しなくなりました。",
                  "ko-KR": "Windows에서 동영상 프로젝트 이동·삭제가 더 이상 실패하지 않아요.",
                  "hi-IN": "Windows पर वीडियो प्रोजेक्ट हटाना या ले जाना अब विफल नहीं होता।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.56",
    date: "November 14, 2026",
    added: [
      "Custom themes: describe the look you want and the agent writes a theme with its own colors and an animated background, in Claude Code's mod format.",
      "Twenty animated backgrounds come installed with Anthropic's theme-examples plugin: type /custom-theme to pick one for a project or for one session.",
      "Settings › General › Title generation chooses who names new sessions: automatically, Codex, Claude Haiku or nobody, with a button to test it.",
      "Settings › About shows your version and its updates, where your data lives and the details to attach to a bug report.",
    ],
    improved: [
      "While the agent uses your computer, a glowing rainbow frame lights the edges of the screen and gathers where it clicks.",
      "While the agent uses your computer, Nyxs moves to a small window in the bottom right corner so you can watch it work, and goes back when it's done.",
      "The dropdowns in Settings open the app's own menu instead of the system's list.",
      "In a narrow window the title bar hides the music player and the history arrows instead of showing scrollbars.",
    ],
    fixed: [
      "The description of a / command stays on screen and no longer moves the chat.",
      "A skill named like a built-in command, such as commit, is listed once.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Themes made by the agent", "es-ES": "Temas que hace el agente", "fr-FR": "Thèmes créés par l'agent",
            "de-DE": "Themes vom Agenten", "it-IT": "Temi creati dall'agente", "pt-BR": "Temas feitos pelo agente",
            "id-ID": "Tema buatan agen", "ja-JP": "エージェントが作るテーマ", "ko-KR": "에이전트가 만드는 테마", "hi-IN": "एजेंट की बनाई थीम",
          },
          desc: {
            "en-US": "Describe a look and the agent writes a theme with colors and an animated background.",
            "es-ES": "Describe un estilo y el agente crea un tema con colores y un fondo animado.",
            "fr-FR": "Décris un style et l'agent crée un thème avec couleurs et fond animé.",
            "de-DE": "Beschreib einen Stil: Der Agent baut ein Theme mit Farben und Animation.",
            "it-IT": "Descrivi uno stile e l'agente crea un tema con colori e sfondo animato.",
            "pt-BR": "Descreva um estilo e o agente cria um tema com cores e fundo animado.",
            "id-ID": "Jelaskan gayanya dan agen membuat tema dengan warna dan latar animasi.",
            "ja-JP": "見た目を伝えると、色と動く背景つきのテーマを作ります。",
            "ko-KR": "원하는 스타일을 말하면 색과 움직이는 배경이 있는 테마를 만들어요.",
            "hi-IN": "स्टाइल बताइए, एजेंट रंगों और एनिमेटेड बैकग्राउंड वाली थीम बनाएगा।",
          },
          scene: {
            kind: "reactions",
            steps: [
              {
                pose: "code",
                text: {
                  "en-US": "an ocean theme please", "es-ES": "un tema de mar", "fr-FR": "un thème océan", "de-DE": "ein meer-theme bitte",
                  "it-IT": "un tema mare", "pt-BR": "um tema de mar", "id-ID": "tema laut dong", "ja-JP": "海っぽいテーマにして",
                  "ko-KR": "바다 테마로 해줘", "hi-IN": "समुद्र वाली थीम",
                },
              },
              {
                pose: "celebrate",
                text: {
                  "en-US": "love it!", "es-ES": "¡me encanta!", "fr-FR": "j'adore !", "de-DE": "super!", "it-IT": "che bello!",
                  "pt-BR": "amei!", "id-ID": "keren!", "ja-JP": "最高！", "ko-KR": "멋져!", "hi-IN": "बढ़िया!",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "20 animated backgrounds", "es-ES": "20 fondos animados", "fr-FR": "20 fonds animés",
            "de-DE": "20 bewegte Hintergründe", "it-IT": "20 sfondi animati", "pt-BR": "20 fundos animados",
            "id-ID": "20 latar animasi", "ja-JP": "20種類の動く背景", "ko-KR": "움직이는 배경 20가지", "hi-IN": "20 एनिमेटेड बैकग्राउंड",
          },
          desc: {
            "en-US": "Type /custom-theme to pick one for a project or just this session.",
            "es-ES": "Escribe /custom-theme y elige uno para el proyecto o solo esta sesión.",
            "fr-FR": "Tape /custom-theme et choisis-en un pour le projet ou cette session.",
            "de-DE": "Tippe /custom-theme und wähle einen für das Projekt oder die Sitzung.",
            "it-IT": "Scrivi /custom-theme e scegline uno per il progetto o questa sessione.",
            "pt-BR": "Digite /custom-theme e escolha um para o projeto ou esta sessão.",
            "id-ID": "Ketik /custom-theme dan pilih satu untuk proyek atau sesi ini.",
            "ja-JP": "/custom-theme でプロジェクトやこのセッションに設定できます。",
            "ko-KR": "/custom-theme로 프로젝트나 이 세션에 적용할 수 있어요.",
            "hi-IN": "/custom-theme लिखें और प्रोजेक्ट या इस सत्र के लिए चुनें।",
          },
          scene: { kind: "icon", icon: "palette" },
        },
        {
          title: {
            "en-US": "Watch it use your PC", "es-ES": "Míralo usar tu PC", "fr-FR": "Regarde-le sur ton PC",
            "de-DE": "Sieh ihm am PC zu", "it-IT": "Guardalo usare il PC", "pt-BR": "Veja ele usar seu PC",
            "id-ID": "Lihat agen pakai PC-mu", "ja-JP": "PC操作を見守れる", "ko-KR": "PC 조작을 지켜보세요", "hi-IN": "PC पर काम देखें",
          },
          desc: {
            "en-US": "Nyxs moves to a corner and a glowing frame lights the screen while the agent works.",
            "es-ES": "Nyxs se va a una esquina y un marco de luz rodea la pantalla mientras trabaja.",
            "fr-FR": "Nyxs se range dans un coin et un cadre lumineux entoure l'écran.",
            "de-DE": "Nyxs rückt in die Ecke, ein Leuchtrahmen zeigt, dass der Agent arbeitet.",
            "it-IT": "Nyxs si sposta in un angolo e una cornice di luce avvolge lo schermo.",
            "pt-BR": "O Nyxs vai para um canto e uma moldura de luz cerca a tela.",
            "id-ID": "Nyxs pindah ke pojok dan bingkai bercahaya mengelilingi layar.",
            "ja-JP": "作業中はNyxsが隅に移動し、光る枠が画面を囲みます。",
            "ko-KR": "작업하는 동안 Nyxs는 구석으로 가고 빛나는 테두리가 화면을 감싸요.",
            "hi-IN": "काम के दौरान Nyxs कोने में जाता है और स्क्रीन पर चमकता फ्रेम दिखता है।",
          },
          scene: {
            kind: "mascot",
            steps: [
              {
                pose: "search",
                label: {
                  "en-US": "Opening Discord", "es-ES": "Abriendo Discord", "fr-FR": "Ouvre Discord", "de-DE": "Öffne Discord",
                  "it-IT": "Apro Discord", "pt-BR": "Abrindo o Discord", "id-ID": "Membuka Discord", "ja-JP": "Discordを起動中",
                  "ko-KR": "Discord 여는 중", "hi-IN": "Discord खोल रहा है",
                },
              },
              {
                pose: "code",
                label: {
                  "en-US": "Joining the channel", "es-ES": "Entrando al canal", "fr-FR": "Rejoint le salon", "de-DE": "Trete dem Kanal bei",
                  "it-IT": "Entro nel canale", "pt-BR": "Entrando no canal", "id-ID": "Masuk ke kanal", "ja-JP": "チャンネルに参加中",
                  "ko-KR": "채널 들어가는 중", "hi-IN": "चैनल में जुड़ रहा है",
                },
              },
              {
                pose: "celebrate",
                label: {
                  "en-US": "Done", "es-ES": "Listo", "fr-FR": "C'est fait", "de-DE": "Fertig", "it-IT": "Fatto",
                  "pt-BR": "Pronto", "id-ID": "Selesai", "ja-JP": "完了", "ko-KR": "완료", "hi-IN": "हो गया",
                },
              },
            ],
          },
        },
        {
          title: {
            "en-US": "Titles your way", "es-ES": "Títulos a tu manera", "fr-FR": "Des titres à ta façon",
            "de-DE": "Titel nach Wunsch", "it-IT": "Titoli a modo tuo", "pt-BR": "Títulos do seu jeito",
            "id-ID": "Judul sesuai pilihanmu", "ja-JP": "タイトルを自由に", "ko-KR": "제목 생성 방식 선택", "hi-IN": "शीर्षक आपकी पसंद से",
          },
          desc: {
            "en-US": "Pick Codex, Claude Haiku or automatic to name new sessions, and test it.",
            "es-ES": "Elige Codex, Claude Haiku o automático para titular sesiones, y pruébalo.",
            "fr-FR": "Choisis Codex, Claude Haiku ou automatique pour nommer les sessions.",
            "de-DE": "Wähle Codex, Claude Haiku oder automatisch für Sitzungstitel.",
            "it-IT": "Scegli Codex, Claude Haiku o automatico per i titoli delle sessioni.",
            "pt-BR": "Escolha Codex, Claude Haiku ou automático para nomear as sessões.",
            "id-ID": "Pilih Codex, Claude Haiku, atau otomatis untuk judul sesi baru.",
            "ja-JP": "新しいセッションのタイトルをCodexやClaude Haikuで付けられます。",
            "ko-KR": "새 세션 제목을 Codex, Claude Haiku 또는 자동으로 붙여요.",
            "hi-IN": "नए सत्रों के शीर्षक Codex, Claude Haiku या अपने-आप दें।",
          },
          scene: { kind: "icon", icon: "message" },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "2 more changes in this version.", "es-ES": "2 cambios más en esta versión.", "fr-FR": "2 autres changements dans cette version.",
            "de-DE": "2 weitere Änderungen in dieser Version.", "it-IT": "Altre 2 novità in questa versione.", "pt-BR": "Mais 2 mudanças nesta versão.",
            "id-ID": "2 perubahan lain di versi ini.", "ja-JP": "このバージョンのその他の変更2つ。", "ko-KR": "이번 버전의 다른 변경 사항 2가지.", "hi-IN": "इस संस्करण में 2 और बदलाव।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "new",
                text: {
                  "en-US": "An About page in Settings shows your version and system.",
                  "es-ES": "Ajustes tiene una página Acerca de con tu versión y sistema.",
                  "fr-FR": "Une page À propos montre ta version et ton système.",
                  "de-DE": "Neue Seite „Über“ mit Version und System in den Einstellungen.",
                  "it-IT": "Una pagina Info nelle Impostazioni mostra versione e sistema.",
                  "pt-BR": "Uma página Sobre nos Ajustes mostra sua versão e sistema.",
                  "id-ID": "Halaman Tentang di Pengaturan menampilkan versi dan sistem.",
                  "ja-JP": "設定に「情報」ページ。バージョンとシステムを確認できます。",
                  "ko-KR": "설정의 정보 페이지에서 버전과 시스템을 볼 수 있어요.",
                  "hi-IN": "सेटिंग्स में अबाउट पेज: आपका संस्करण और सिस्टम।",
                },
              },
              {
                tag: "fixed",
                text: {
                  "en-US": "The / menu stays on screen and no longer repeats commands.",
                  "es-ES": "El menú / ya no se sale de pantalla ni repite comandos.",
                  "fr-FR": "Le menu / reste à l'écran et ne répète plus les commandes.",
                  "de-DE": "Das /-Menü bleibt im Bild und zeigt Befehle nicht doppelt.",
                  "it-IT": "Il menu / resta nello schermo e non ripete i comandi.",
                  "pt-BR": "O menu / fica na tela e não repete mais comandos.",
                  "id-ID": "Menu / tetap di layar dan tak lagi mengulang perintah.",
                  "ja-JP": "/メニューが画面からはみ出さず、重複も出なくなりました。",
                  "ko-KR": "/ 메뉴가 화면 밖으로 나가지 않고 중복도 사라졌어요.",
                  "hi-IN": "/ मेनू अब स्क्रीन पर रहता है और दोहराता नहीं।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.55",
    date: "November 13, 2026",
    added: [
      "A new orangutan mascot replaces the raccoon, with its own animation for each thing the agent does: thinking, reading, editing, celebrating, napping and more.",
      "Dictate and watch your words appear in the message box as you speak, in any language; the final transcript replaces them when you stop.",
    ],
    improved: [
      "The mascot is sharper and a little bigger, and moves from one animation to the next with a soft fade instead of a cut.",
      "When live dictation isn't available, the microphone records your message and transcribes it as before.",
      "The next-message suggestion no longer shows a Tab chip; Tab still takes it.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Meet the new orangutan", "es-ES": "Conoce al nuevo orangután", "fr-FR": "Un nouvel orang-outan",
            "de-DE": "Der neue Orang-Utan", "it-IT": "Ecco il nuovo orango", "pt-BR": "O novo orangotango",
            "id-ID": "Maskot orangutan baru", "ja-JP": "新しいオランウータン", "ko-KR": "새 오랑우탄 마스코트", "hi-IN": "नया ओरांगुटान मैस्कॉट",
          },
          desc: {
            "en-US": "It replaces the raccoon, with its own animation for each thing the agent does.",
            "es-ES": "Sustituye al mapache, con una animación para cada cosa que hace el agente.",
            "fr-FR": "Il remplace le raton laveur, avec une animation pour chaque action de l'agent.",
            "de-DE": "Er ersetzt den Waschbären, mit einer Animation für alles, was der Agent tut.",
            "it-IT": "Sostituisce il procione, con un'animazione per ogni cosa che fa l'agente.",
            "pt-BR": "Substitui o guaxinim, com uma animação para cada coisa que o agente faz.",
            "id-ID": "Menggantikan rakun, dengan animasi untuk setiap hal yang dilakukan agen.",
            "ja-JP": "アライグマに代わって登場。エージェントの動きごとにアニメーションします。",
            "ko-KR": "너구리 대신 등장해, 에이전트가 하는 일마다 다른 애니메이션을 보여줘요.",
            "hi-IN": "यह रैकून की जगह लेता है, एजेंट के हर काम के लिए अलग एनिमेशन के साथ।",
          },
          scene: { kind: "icon", icon: "sparkles" },
        },
        {
          title: {
            "en-US": "Dictate in real time", "es-ES": "Dicta en tiempo real", "fr-FR": "Dicte en temps réel",
            "de-DE": "Diktieren in Echtzeit", "it-IT": "Detta in tempo reale", "pt-BR": "Dite em tempo real",
            "id-ID": "Dikte secara langsung", "ja-JP": "リアルタイムで音声入力", "ko-KR": "실시간 음성 입력", "hi-IN": "बोलते-बोलते लिखें",
          },
          desc: {
            "en-US": "Your words appear in the message box as you speak, in any language.",
            "es-ES": "Tus palabras aparecen en el cuadro mientras hablas, en cualquier idioma.",
            "fr-FR": "Tes mots s'écrivent pendant que tu parles, dans n'importe quelle langue.",
            "de-DE": "Deine Worte erscheinen schon beim Sprechen, in jeder Sprache.",
            "it-IT": "Le parole compaiono nella casella mentre parli, in qualsiasi lingua.",
            "pt-BR": "Suas palavras aparecem na caixa enquanto você fala, em qualquer idioma.",
            "id-ID": "Kata-katamu muncul di kotak pesan saat kamu bicara, dalam bahasa apa pun.",
            "ja-JP": "話すそばから入力欄に言葉が表示されます。どの言語でも使えます。",
            "ko-KR": "말하는 동안 입력창에 바로 글자가 나타나요. 어떤 언어든 돼요.",
            "hi-IN": "बोलते ही आपके शब्द संदेश बॉक्स में दिखते हैं, किसी भी भाषा में।",
          },
          scene: {
            kind: "reply",
            quote: {
              "en-US": "Add a dark mode to settings", "es-ES": "Añade un modo oscuro", "fr-FR": "Ajoute un mode sombre",
              "de-DE": "Füge einen Dunkelmodus hinzu", "it-IT": "Aggiungi una modalità scura", "pt-BR": "Adicione um modo escuro",
              "id-ID": "Tambahkan mode gelap", "ja-JP": "ダークモードを追加して", "ko-KR": "다크 모드를 추가해 줘", "hi-IN": "डार्क मोड जोड़ दो",
            },
            voice: true,
          },
        },
        {
          title: {
            "en-US": "And also", "es-ES": "Y además", "fr-FR": "Et aussi", "de-DE": "Außerdem", "it-IT": "E inoltre",
            "pt-BR": "E também", "id-ID": "Selain itu", "ja-JP": "そのほか", "ko-KR": "그 밖에", "hi-IN": "और भी",
          },
          desc: {
            "en-US": "2 improvements in this version.", "es-ES": "2 mejoras en esta versión.", "fr-FR": "2 améliorations dans cette version.",
            "de-DE": "2 Verbesserungen in dieser Version.", "it-IT": "2 miglioramenti in questa versione.", "pt-BR": "2 melhorias nesta versão.",
            "id-ID": "2 peningkatan di versi ini.", "ja-JP": "このバージョンの改善点は2つ。", "ko-KR": "이번 버전의 개선 사항 2가지.", "hi-IN": "इस संस्करण में 2 सुधार।",
          },
          scene: {
            kind: "list",
            items: [
              {
                tag: "improved",
                text: {
                  "en-US": "The mascot is sharper and fades softly between moods.",
                  "es-ES": "La mascota se ve más nítida y cambia de gesto con un fundido.",
                  "fr-FR": "La mascotte est plus nette et change d'humeur en fondu.",
                  "de-DE": "Das Maskottchen ist schärfer und wechselt sanft die Pose.",
                  "it-IT": "La mascotte è più nitida e cambia posa con una dissolvenza.",
                  "pt-BR": "O mascote está mais nítido e muda de pose suavemente.",
                  "id-ID": "Maskot lebih tajam dan berganti pose dengan halus.",
                  "ja-JP": "マスコットがより鮮明に。ポーズはなめらかに切り替わります。",
                  "ko-KR": "마스코트가 더 선명해지고 동작이 부드럽게 바뀌어요.",
                  "hi-IN": "मैस्कॉट अब ज़्यादा साफ़ है और मुद्रा धीरे से बदलता है।",
                },
              },
              {
                tag: "improved",
                text: {
                  "en-US": "The next-message suggestion no longer shows a Tab chip.",
                  "es-ES": "La sugerencia del siguiente mensaje ya no muestra el chip Tab.",
                  "fr-FR": "La suggestion du message suivant n'affiche plus la puce Tab.",
                  "de-DE": "Der Vorschlag für die nächste Nachricht zeigt kein Tab mehr.",
                  "it-IT": "Il suggerimento del messaggio successivo non mostra più Tab.",
                  "pt-BR": "A sugestão da próxima mensagem não mostra mais o Tab.",
                  "id-ID": "Saran pesan berikutnya tak lagi menampilkan chip Tab.",
                  "ja-JP": "次のメッセージの候補にTabの表示が出なくなりました。",
                  "ko-KR": "다음 메시지 제안에 Tab 표시가 더 이상 나오지 않아요.",
                  "hi-IN": "अगले संदेश के सुझाव में अब Tab चिप नहीं दिखती।",
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    version: "0.8.54",
    date: "November 12, 2026",
    added: [
      "Choose the notification sound in Settings › General: 14 sounds or none, and each one plays as you pick it.",
      "The card that offers a new version shows each novelty with a small animated demo in your language, starting with the next update.",
    ],
    improved: [
      "While the model writes, each new word comes in blurred and clears, instead of appearing next to a pulsing bar.",
      "The restart message after an update is shorter and fits on one line in every language.",
    ],
    card: {
      v: 1,
      slides: [
        {
          title: {
            "en-US": "Pick a notification sound", "es-ES": "Elige el sonido de aviso", "fr-FR": "Choisis le son des alertes",
            "de-DE": "Wähle deinen Hinweiston", "it-IT": "Scegli il suono degli avvisi", "pt-BR": "Escolha o som dos avisos",
            "id-ID": "Pilih suara notifikasi", "ja-JP": "通知音を選べます", "ko-KR": "알림음을 고를 수 있어요", "hi-IN": "सूचना की ध्वनि चुनें",
          },
          desc: {
            "en-US": "14 sounds, or none, in Settings. Each one plays as you pick it.",
            "es-ES": "14 sonidos, o ninguno, en Ajustes. Cada uno suena al elegirlo.",
            "fr-FR": "14 sons, ou aucun, dans les réglages. Chacun se joue quand tu le choisis.",
            "de-DE": "14 Töne oder keiner, in den Einstellungen. Jeder spielt, wenn du ihn wählst.",
            "it-IT": "14 suoni, o nessuno, nelle impostazioni. Ognuno suona quando lo scegli.",
            "pt-BR": "14 sons, ou nenhum, nas configurações. Cada um toca ao ser escolhido.",
            "id-ID": "14 suara, atau tanpa suara, di pengaturan. Tiap suara diputar saat dipilih.",
            "ja-JP": "設定で14種類の音か無音を選べます。選ぶとその場で鳴ります。",
            "ko-KR": "설정에서 14가지 소리나 무음을 고를 수 있고, 고르면 바로 들려요.",
            "hi-IN": "सेटिंग्स में 14 ध्वनियाँ या कोई नहीं। चुनते ही ध्वनि बजती है।",
          },
          scene: { kind: "icon", icon: "bell" },
        },
        {
          title: {
            "en-US": "Replies fade in as written", "es-ES": "Respuestas más suaves", "fr-FR": "Des réponses plus fluides",
            "de-DE": "Weichere Antworten", "it-IT": "Risposte più fluide", "pt-BR": "Respostas mais suaves",
            "id-ID": "Balasan lebih halus", "ja-JP": "返信がなめらかに表示", "ko-KR": "답변이 부드럽게 나타나요", "hi-IN": "जवाब धीरे-धीरे उभरते हैं",
          },
          desc: {
            "en-US": "While the model writes, each new word comes in blurred and clears.",
            "es-ES": "Mientras el modelo escribe, cada palabra nueva entra borrosa y se aclara.",
            "fr-FR": "Pendant que le modèle écrit, chaque mot arrive flou puis devient net.",
            "de-DE": "Während das Modell schreibt, erscheint jedes neue Wort erst unscharf, dann klar.",
            "it-IT": "Mentre il modello scrive, ogni parola entra sfocata e poi si schiarisce.",
            "pt-BR": "Enquanto o modelo escreve, cada palavra entra desfocada e fica nítida.",
            "id-ID": "Saat model menulis, tiap kata baru muncul buram lalu jelas.",
            "ja-JP": "モデルが書いている間、新しい単語はぼやけて現れ、くっきりします。",
            "ko-KR": "모델이 쓰는 동안 새 단어가 흐릿하게 나타났다가 선명해져요.",
            "hi-IN": "मॉडल के लिखते समय हर नया शब्द धुंधला आता है और फिर साफ़ होता है।",
          },
          scene: { kind: "icon", icon: "message" },
        },
        {
          title: {
            "en-US": "A new update card", "es-ES": "Una nueva tarjeta de versión", "fr-FR": "Nouvelle carte de version",
            "de-DE": "Neue Update-Karte", "it-IT": "Nuova scheda novità", "pt-BR": "Novo cartão de atualização",
            "id-ID": "Kartu pembaruan baru", "ja-JP": "新しいアップデートカード", "ko-KR": "새 업데이트 카드", "hi-IN": "नया अपडेट कार्ड",
          },
          desc: {
            "en-US": "From the next version on, each novelty comes with a small animated demo.",
            "es-ES": "Desde la próxima versión, cada novedad llega con una pequeña demo animada.",
            "fr-FR": "Dès la prochaine version, chaque nouveauté arrive avec une petite démo animée.",
            "de-DE": "Ab der nächsten Version kommt jede Neuheit mit einer kleinen animierten Demo.",
            "it-IT": "Dalla prossima versione, ogni novità arriva con una piccola demo animata.",
            "pt-BR": "A partir da próxima versão, cada novidade vem com uma pequena demo animada.",
            "id-ID": "Mulai versi berikutnya, tiap fitur baru hadir dengan demo animasi kecil.",
            "ja-JP": "次のバージョンから、新機能ごとに小さなアニメーションのデモが付きます。",
            "ko-KR": "다음 버전부터 새 기능마다 작은 애니메이션 데모가 함께 나와요.",
            "hi-IN": "अगले संस्करण से हर नई सुविधा एक छोटे एनिमेटेड डेमो के साथ आएगी।",
          },
          scene: { kind: "mascot", steps: [{ pose: "wave" }] },
        },
      ],
    },
  },
  {
    version: "0.8.53",
    date: "November 12, 2026",
    added: [
      "A new crochet raccoon mascot sits on the message box in every session, not only in new ones.",
      "The mascot shows what the agent is doing: it thinks, searches with a magnifying glass while reading code, and types on a laptop while editing or running commands.",
      "The mascot reacts to what you write: it celebrates a thank-you, looks sad when something isn't working, and covers its eyes at an apology.",
      "A new session opens with the mascot taking out its laptop and typing once, then settling down.",
      "Replying to selected text now has the microphone of the main message box, to dictate the reply.",
      "Attach images and files to a reply about selected text, with the + button or by pasting a screenshot.",
      "While replying to selected text, elements picked in the browser and its annotated screenshots go into that reply.",
    ],
    improved: [
      "The mascot waves once when the agent needs your answer, falls asleep after a few quiet minutes, and is surprised when a reply ends on an error.",
      "Clicking the browser panel no longer closes a reply to selected text, so you can pick elements for it.",
    ],
  },
  {
    version: "0.8.52",
    date: "November 11, 2026",
    added: [
      "The side chat opens in the side panel from the ⋮ menu, looks and scrolls like the main chat, and uses the same message box.",
      "Minimize the side chat to a card you can drag to any corner of the chat area, clear of the sidebar and the side panel.",
    ],
    improved: [
      "Each session keeps its own side chat: switching sessions hides it and coming back shows it again.",
      "The side chat appears once a session has messages, so there is always something to ask about.",
      "The Changes view opens faster: it shows the last result at once, reads git in parallel, and starts loading when you point at its button.",
      "Moving between files in the Changes view jumps straight to them, without a scrolling animation.",
    ],
    fixed: [
      "Deleted sessions came back after a reload or a save.",
      "Projects stopped copying their old data folder every 10 seconds, which slowed down opening sessions.",
    ],
  },
  {
    version: "0.8.51",
    date: "November 11, 2026",
    improved: [
      "Sessions load at once again: copying what an older Nyxs writes in a project's old data folder no longer holds up reading them.",
      "A deleted session leaves Recents right away.",
      "Opening a session no longer moves it to the top of Recents as just used.",
      "The Git bar and Recents show the same PR when a session has several.",
    ],
    fixed: [
      "A session deleted while it was being saved, or while another one was deleted, came back to Recents.",
      "At startup, projects showed \"No conversations yet\" until their sessions loaded.",
    ],
  },
  {
    version: "0.8.50",
    date: "November 11, 2026",
    added: [
      "Settings › Privacy lists everything that goes through the Nyxs service, with switches for chat titles, image descriptions, semantic search and device details.",
      "Semantic search asks once per project before sending its files to the Nyxs service.",
      "Routines can be edited.",
      "In Manage models you can set the context window of a local or custom model by hand.",
      "Files in UTF-16 or Latin-1 open read-only with their encoding shown, instead of being converted when saved.",
      "With auto save off, leaving a file with unsaved changes asks whether to save, discard or stay.",
      "Links that open a new window on a website open in a new tab of the built-in browser.",
      "A notice tells you when Nyxs left an unreadable data file alone, or when a rewind couldn't restore some files.",
    ],
    improved: [
      "The built-in browser and computer use ask for permission in Ask and Plan modes, like the other actions.",
      "Dangerous shell commands are recognized behind .exe, quotes, paths, sudo and bash -c, and chaining commands no longer slips past an \"ask\" rule.",
      "Project settings that run commands or loosen permissions wait until you trust the project.",
      "Plugins and skills install without shell commands, at the commit their catalog reviewed, and Claude-format plugins load their hooks and MCP servers.",
      "Each turn uses the permissions, hooks and MCP servers of its own project, even while another project is open.",
      "Effort now works on Claude 4.6 and later, Claude 5 and Gemini 3 models.",
      "Language servers install on first use, skip broken binaries and report the edited file's real diagnostics.",
      "Chats save only what changed, keep saving during long replies and no longer pause the window.",
      "On Windows, the processes Nyxs starts close with it, even when the app ends abruptly.",
      "Each project gets a data folder of its own, so two projects never share sessions or history; the old folder is copied, never deleted.",
      "Numbered lists, bold code, bare links and links to project files show correctly in the chat.",
      "Recents, Routines, the browser and plugin errors follow the app's language.",
      "Esc stops a computer-use action at once and lets go of any key or button it was holding.",
    ],
    fixed: [
      "Reopening a session that has its own worktree could delete that folder and its uncommitted work.",
      "Reverting could delete files when an earlier snapshot was missing.",
      "A settings file with a typo was ignored and then overwritten, and an unreadable chat list or session was saved over as empty.",
      "A page in the preview could take over the Nyxs window, and other websites could read files from the previewed folder.",
      "Typing \\, @, # or | with AltGr on Spanish, German or French keyboards triggered shortcuts instead.",
      "A permission card no longer takes the keyboard while you are typing.",
      "Stopping a turn no longer saves its steps twice, and a turn that fails midway shows its error.",
      "Queued messages are sent when their chat finishes, even while you look at another chat.",
      "Replies are no longer forced into Spanish when you write in Portuguese, French or Italian.",
      "Claude Code no longer updates itself while a turn is running.",
      "Diffs of files with accents or ñ in their names show their changes.",
      "The file tools, preview and language servers work in local projects on macOS and Linux, and language servers work in SSH projects.",
      "Editing, retrying or forking a chat with Grok, Cursor, Codex or Antigravity no longer carries on the old conversation.",
      "The chat box keeps your message and attachments when sending fails.",
      "Find in chat also searches older messages.",
      "Clearing the browser's data no longer deletes saved passwords.",
      "Commands on a remote machine no longer hang when they leave something running, and their output isn't cut short.",
    ],
  },
  {
    version: "0.8.49",
    date: "November 10, 2026",
    added: [
      "On Windows, the built-in browser offers to save the passwords you type into websites and fills them in next time.",
    ],
    improved: [
      "Nyxs has a new app identifier; your settings, chats, browser sign-ins and API keys move over by themselves on the first launch. On macOS, Accessibility and Screen Recording need to be allowed one more time, and from now on they stay allowed across updates.",
    ],
    fixed: [
      "Installing an update on Windows no longer fails because the app or one of its processes is still running.",
    ],
  },
  {
    version: "0.8.48",
    date: "November 10, 2026",
    improved: [
      "The Mac app is now signed and notarized by Apple, so it installs and opens without warnings, and Apple Silicon Macs no longer report the download as damaged.",
    ],
  },
  {
    version: "0.8.47",
    date: "November 10, 2026",
    added: [
      "On a remote machine, Claude Code installs or updates itself on the first turn, so you only need to sign in.",
      "Dev servers start on remote Linux and macOS machines, installing Node and missing dependencies when needed.",
      "A session now shows every pull request it opens, including ones opened from another folder or worktree, through GitHub tools, or on the web after the agent pushed the branch.",
    ],
    improved: [
      "A session's pull request keeps its status after its branch or worktree is deleted, and the Git bar shows that pull request instead of offering to create one.",
      "When GitHub can't be read (gh not signed in or no access to the repository), the session shows a gray pull request icon that says why.",
      "A session is archived only once all of its pull requests are merged or closed.",
      "The background tasks panel shows only the open project's tasks, and clearing finished tasks only clears those.",
      "Session titles are written in the language of your first message instead of the app's language.",
      "A session's name in Recents shows a tooltip only when it is cut off.",
    ],
    fixed: [
      "A pull request the agent opened from a temporary worktree now shows in Recents.",
      "The built-in browser's page stays inside its panel while you drag or resize it quickly.",
      "Chat scrolling while a reply is being written is steadier.",
    ],
  },
  {
    version: "0.8.46",
    date: "November 6, 2026",
    added: [
      "The agent can drive the video editor live, the way it drives the browser: it opens projects, edits clips, checks frames and renders while you watch, and every change can be undone.",
      "Claude Code and other CLI agents can now use the video editor too, so they make and change videos in far fewer steps.",
      "The agent can change many clips in one step, review a video on a single sheet of frames, record a web app and make an original music bed.",
    ],
    improved: [
      "Renders encode on an NVIDIA GPU when one is available, or on a Mac's video encoder, using much less CPU and keeping your computer responsive; the render queue shows which was used.",
      "Rendering again after changing only the timeline starts sooner.",
      "The list of video projects updates by itself, and new files in a project's media folder appear in it.",
    ],
    fixed: [
      "Opening a video that is already inside a project opens that project instead of copying the file into a new one.",
      "Opening and closing a project without editing it no longer rewrites its timeline.",
    ],
  },
  {
    version: "0.8.45",
    date: "November 5, 2026",
    added: [
      "A music player in the title bar shows the song, artist, cover and progress, with buttons to skip, pause, change the volume and mute.",
      "Connect YouTube Music in Settings > Music and it plays with your account without opening any page.",
      "The music icon in the title bar searches as you type, on YouTube Music and in your own music folder, without stopping the song playing.",
      "Ask the agent to play a song, pause, skip it or change the volume.",
      "On Windows the player can also show and control what plays in other apps, such as Spotify or your browser.",
      "A visual shown in another panel now works like a canvas: select elements and send them to the chat, draw on it, reload it, try phone, tablet and desktop sizes, copy it as an image or download it.",
      "Settings > General shows the installed version and lets you check for updates.",
    ],
    improved: [
      "The agent respects the tabs you have open in the built-in browser: it reuses the tab of the project it is testing and opens any other site in a tab of its own.",
      "When the agent writes a new visual, it replaces the one open in the panel, so asking for a change shows the result there.",
    ],
    fixed: [
      "What the agent does in the built-in browser in one session no longer shows in or changes another session's browser.",
      "A page opened by an agent now appears in that agent's chat, not in the one you happen to be looking at.",
      "A page can no longer send an element to the chat while the element picker is off.",
    ],
  },
  {
    version: "0.8.44",
    date: "November 5, 2026",
    added: [
      "A new Video view lets you make and edit videos inside Nyxs, with a live player, a multi-track timeline, an inspector and a media bin.",
      "Open a video file you already have, or an existing Remotion project, and edit it: trim, split, change speed, detach the audio, freeze a frame or remove silences.",
      "Render to MP4, WebM, ProRes or GIF from a queue that shows progress and keeps running when you close the dialog.",
      "Ask the agent for a video or a change to one: it creates the project, looks at the frames it made, adds captions, cuts silences or filler words, and renders the result.",
      "Rename, duplicate or delete video projects from their menu; deleting moves the folder to the recycle bin.",
      "Red is a new color for highlighting text in the chat.",
    ],
    improved: [
      "The list of an agent's steps now shows connecting lines that branch into each step.",
      "Highlight colors in the chat are brighter and easier to see.",
    ],
    fixed: [
      "The glowing frame shown during computer use no longer slows down the whole PC.",
    ],
  },
  {
    version: "0.8.43",
    date: "November 4, 2026",
    added: [
      "Computer use on macOS 14 or later: the agent can see your screen, use the mouse and the keyboard, and read windows' buttons and fields by name, with the same glowing frame and Esc to stop.",
      "On a Mac, Settings shows whether Nyxs has the Accessibility and Screen Recording permissions computer use needs, with a button that opens the right pane of System Settings.",
      "A new session shows a field of drifting letters behind the empty screen that brightens under the pointer and ripples where you click.",
    ],
    improved: [
      "Prompt suggestions propose the next concrete step or an answer to the agent's question, and never a question of their own.",
    ],
  },
  {
    version: "0.8.42",
    date: "November 3, 2026",
    improved: [
      "When the model picker has more providers than fit, arrows and faded edges show there are more, and the mouse wheel scrolls through them.",
      "The permission mode button looks the same in every mode, including Skip permissions, so it's easier to read.",
    ],
    fixed: [
      "Tooltips and menus show in front of the browser page instead of behind it, without freezing a playing video.",
      "A dialog that grows after opening, like deleting a session with uncommitted files, is no longer partly hidden behind the browser page.",
    ],
  },
  {
    version: "0.8.41",
    date: "November 2, 2026",
    added: [
      "Computer use on Windows: turn it on in Settings and the agent can see your screen and use the mouse, the keyboard and your open windows to work in desktop apps.",
      "The agent reads a window's buttons and fields by name and acts on them directly, which hits far more reliably than clicking at coordinates.",
      "While the agent uses your computer, a glowing frame with a notice surrounds the screen, and pressing Esc stops it from anywhere.",
      "Claude Code, Codex and the other CLI agents get computer use too, with the same frame, Esc and permissions.",
    ],
    improved: [
      "A command's output in the chat sits unboxed under its row like a code block, with a copy button, and long lines wrap.",
      "A command that ends with a non-zero code no longer shows a warning sign, since many do without anything going wrong.",
    ],
    fixed: [
      "Clicking into the browser's address bar shows the full address right away.",
    ],
  },
  {
    version: "0.8.40",
    date: "November 1, 2026",
    added: [
      "A reply from an API model that the app cut off by closing, crashing or restarting carries on by itself when the app comes back within a few minutes, or shows a Continue button.",
    ],
    improved: [
      "Animations stay smooth with several sessions working at once: sessions you aren't looking at update their text less often.",
      "Write keeps each unchanged line's own line ending in files that mix Windows and Unix line endings.",
    ],
    fixed: [
      "On Windows, two edits to the same file at the same moment could undo one another, or an edit could be refused as outside the project.",
      "Typing in the browser's address bar right after opening a page could glue the new text onto the old address.",
    ],
  },
  {
    version: "0.8.39",
    date: "November 1, 2026",
    added: [
      "The context panel shows how the window splits up for every provider, not just Claude Code, with an estimate built from the prompt, tools, memory, skills and conversation Nyxs sends.",
      "The context panel breaks each category into its items, like each MCP server, memory file or skill, marks deferred tools, and explains every row.",
      "An Anthropic API key scoped to an organization can name the workspace it works in, in Settings › Providers.",
    ],
    fixed: [
      "Anthropic API keys from organizations that limit browser access failed to load models or answer.",
      "When several messages from other sessions arrived while a session was busy, it could run two turns at once; now they all go into its next turn together.",
      "Reading a provider's models no longer stays on \"Loading…\" after switching providers midway, and a failed read is retried next time.",
    ],
  },
  {
    version: "0.8.38",
    date: "October 31, 2026",
    added: [
      "The browser's address bar suggests searches from your search engine as you type, like Chrome, and a custom search engine can have its own suggestions address in Settings.",
      "On Windows, the agent can read and use the inside of embedded frames on websites, like videos, payment forms and ads.",
      "Subagents started by Codex, Grok and Antigravity show up in Background tasks with their activity.",
      "A setting to stop read-only commands from being approved automatically in \"Accept edits\" mode.",
    ],
    improved: [
      "Edit diffs in the chat highlight the words that changed and fold long stretches of unchanged lines.",
      "When a turn runs out of output tokens, the chat says so, and if the model was only thinking it retries once.",
      "/compact can be stopped with Esc or the stop button, and automatic compaction leaves a divider in the conversation too.",
      "Rewind leaves alone files that another session or you changed, and lists them, instead of undoing that work.",
      "Console programs the agent starts on Windows no longer flash a window.",
      "Files on remote Windows and macOS machines update right away instead of every two seconds.",
      "The custom provider shows its own icon and translated name in the model menu and in Manage models, and Antigravity CLI has its own icon.",
      "The \"missing API key\" notice is fully translated.",
    ],
    fixed: [
      "Two edits the agent made to the same file at the same time could undo each other.",
      "Edits to files with Windows line endings could leave a stray line break that made Git treat the file as binary.",
      "Commands like `ffprobe -show_entries format=duration` or `git log --format=…` were blocked as if they formatted a disk.",
    ],
  },
  {
    version: "0.8.37",
    date: "October 30, 2026",
    added: [
      "The agent can watch videos: models that take video, like Gemini, Qwen or MiniMax, get the whole clip, and every other model that sees images gets frames with their timestamps. Attach a video or point it at one in your project.",
    ],
    improved: [
      "Images a tool returns, like a screenshot or an image the agent reads, now reach Qwen, MiniMax and other OpenAI-compatible models as images instead of text.",
      "When a model's server limits how many images fit in one request, the agent keeps the newest ones instead of failing.",
      "MiniMax's thinking shows as reasoning instead of appearing as text in the answer.",
      "The jump-to-end button shows a dot wave while the agent works, and an opened reasoning block keeps to an eight-line window.",
      "PR changes show up within seconds in the Git bar and in Recents.",
    ],
    fixed: [
      "Some provider errors showed as \"[object Object]\" instead of the provider's message.",
      "An address typed in the browser while the previous page was still loading could be overwritten.",
    ],
  },
  {
    version: "0.8.36",
    date: "October 30, 2026",
    added: [
      "A merged PR shows a purple card above the Git bar, whether it was merged here, on GitHub or by the agent; several merged PRs stack up into one card you can expand.",
      "Files show the same icons as in VS Code, in the Files panel and in diffs.",
      "Each permission mode has an icon, and the mode button turns red while permissions are skipped.",
    ],
    improved: [
      "Code in the chat looks like Claude Code's: no box, a copy icon right next to it, and long lines wrap instead of scrolling.",
      "Emails and messages the agent drafts for you come in their own block with a copy button.",
      "The Git bar finds your PR and its CI wherever it was opened: from GitHub's site, a terminal, a teammate, a fork, another worktree, or a branch pushed under another name. A new PR's checks show up within seconds.",
    ],
  },
  {
    version: "0.8.35",
    date: "October 30, 2026",
    improved: [
      "A session shows its green PR icon in Recents, and the PR in the Git bar, seconds after the agent opens it, including PRs opened from a worktree or in the middle of a long turn.",
      "Dialogs and menus over a website in the browser cast their shadow on the page, so they look like the rest of the app.",
    ],
    fixed: [
      "Deleting an archived or nested session from Recents did nothing.",
      "Long links in messages overflowed the chat instead of wrapping.",
      "Reading a web page or searching the web could leave a turn stuck on \"Working…\": every web read now has a time limit and stops when you interrupt the turn.",
    ],
  },
  {
    version: "0.8.34",
    date: "October 29, 2026",
    improved: [
      "The update card is redesigned: flip through what's new one item at a time, and the install button shows the download progress.",
      "/compact draws a divider in the conversation while it runs, and leaves one behind showing how much context it freed.",
    ],
    fixed: [
      "On short screens the update card hid its install buttons.",
    ],
  },
  {
    version: "0.8.33",
    date: "October 29, 2026",
    added: [
      "Choose the browser's search engine (Google, DuckDuckGo, Bing, Brave or your own) and get suggestions from the pages you visited and your project's servers as you type.",
      "The changes panel can show uncommitted changes or all of the branch's changes, and its count matches the Git bar.",
      "Remote machines: sign in with a password or key passphrase, and use per-session worktrees and Revert on projects over SSH.",
      "GPT models edit files with apply_patch, the format they handle best.",
      "Grok and Claude Code show a countdown when they wait for a usage limit before retrying.",
    ],
    improved: [
      "The agent's clicks and key presses on websites are real input on Windows, so fullscreen, clipboard and new windows work, and it can click inside embedded frames.",
      "Browser screenshots capture the page itself, even with another window on top.",
      "App shortcuts work while the focus is inside a page in the browser.",
      "Each local page in the browser keeps its own storage and cookies, and follows the Keep cookies setting.",
      "Annotation drawings stay on the page when you scroll, and the agent waits for short page timers after an action.",
      "Long tasks keep going: sub-agents trim their context, and a very long turn summarizes its start instead of failing.",
      "Revert also undoes what a background build or test changed after the turn ended.",
      "The first snapshot of a large folder is about twice as fast and skips big untracked files.",
      "Antigravity can use the built-in browser in every permission mode, keeps your own permission rules, and two Nyxs windows no longer mix up their tools.",
      "Remote projects on Linux see file changes instantly, can open their HTML files in the browser, and links can't lead outside the project.",
      "Stopped tools show a neutral stop icon instead of a red error.",
    ],
    fixed: [
      "The \"Compacting\" notice showed in every session instead of only the one being compacted.",
      "A queued message could land in another chat if you switched sessions as it was sent.",
      "The browser's back and forward buttons and address bar now follow navigation inside a website.",
      "Each browser tab with a local page talks to its own server, even in the background.",
      "Settings pages use the full width, like Providers.",
      "The PowerShell host no longer uses a local network socket, which antivirus software could flag.",
      "Commands started by the agent can no longer launch child processes that escape cleanup when Nyxs closes.",
    ],
  },
  {
    version: "0.8.32",
    date: "October 29, 2026",
    added: [
      "Split view: open two sessions side by side from a session's menu (\"Open to the side\") or by dragging it onto the chat, each with its own conversation and message box.",
      "A warning above the message box when a Claude Code plan limit passes 75% and 90%, and a red notice with the reset time when the plan is out of room.",
      "A \"Push\" button in the Git bar when a pull request is open and there are commits not yet pushed, with \"Pull and push\" if the remote moved.",
      "Reading a YouTube link brings back what is said in the video, with timestamps, not just its title and description.",
      "Grok and Antigravity can ask you questions with options and send their plan for review, and get the visual preview guide and NYXS.md like Claude Code.",
      "In \"Ask\" mode, an agent repeating the same call three times asks you whether to continue instead of looping.",
    ],
    improved: [
      "Claude Code's next-prompt suggestion no longer starts a background process after every reply.",
      "Commits, branch changes and pulls made outside Nyxs show in the Git bar within a second.",
      "Forms, logins and API calls work in the built-in browser's preview of your local app, and the address bar and back/forward follow clicks inside a website.",
      "While a dev server starts, its latest output line shows live, with a button to cancel it.",
      "The rewind dialog counts and lists the files a command changed, not only the ones the agent edited.",
      "Settings pages use the full width of the window, and the Providers list can be browsed with the arrow keys.",
      "Corners across the app are a bit tighter and consistent.",
      "Long prompts reach Antigravity whole instead of being cut at 24,000 characters.",
    ],
    fixed: [
      "Closing Nyxs could leave its process running in the background with no window.",
      "After editing, retrying or forking a message, Claude Code continued from the old conversation instead of the one on screen.",
      "Clicking outside a dialog opened over a website now closes it instead of clicking the page.",
      "Settings › Account could crash on an unexpected answer from the server.",
      "A single page read was summarized as \"Searched once\".",
    ],
  },
  {
    version: "0.8.31",
    date: "October 28, 2026",
    improved: [
      "Nyxs runs on Tauri 2.12 with up-to-date plugins, including a newer auto-updater, notifications and file dialogs.",
      "React, Vite and the AI SDK are updated to their latest compatible versions, with their fixes.",
    ],
  },
  {
    version: "0.8.30",
    date: "October 28, 2026",
    added: [
      "Agents can create new sessions, as in Claude Code Desktop: ask for one and it opens nested under the current session in Recents, on the same model and effort unless you name others (\"with Haiku 5.5, low effort\"), and its first reply comes back to the session that created it.",
      "Claude Code, Codex and other coding agents can list, read, message, create, rename and archive your sessions too.",
      "A session an agent created shows as a card in the chat, with its state and a click to open it, and messages from another session show as \"Message received from…\".",
    ],
    improved: [
      "Recents nests created sessions under their parent with a fold arrow, and deleting a parent asks whether to delete its nested sessions too or move them up a level.",
      "A session created with its own effort keeps it: the picker shows it and changing it there changes only that session.",
      "Models know that a \"session\" means a Nyxs conversation, even typed \"secion\", instead of searching the project's code for it.",
      "The app stays smooth while a long build runs in the background.",
    ],
    fixed: [
      "The window could stop responding when a program running in a terminal ended or restarted itself, for example when an app updated.",
      "Switching projects, removing a worktree, making a PDF or connecting to a remote machine no longer freezes the window while they work.",
      "Attaching a very large file no longer crashes the app: files over 50 MB are not read, and the agent is told why.",
      "Sessions are saved even when Windows briefly locks their file, instead of failing with \"Access denied\".",
      "Messages sent to a session that is busy are delivered when its turn ends, instead of being lost.",
    ],
  },
  {
    version: "0.8.29",
    date: "October 28, 2026",
    added: [
      "Remote machines: a project can live on another computer over SSH (a VPS, the PC at home), and Nyxs reads, edits, searches, runs commands and opens its dev servers there, with the same sessions on every PC.",
      "Keyboard shortcuts to switch sessions (Ctrl+Tab), change the permission mode, model and effort, and pick menu items with 1–9.",
      "File paths in the chat are clickable, with a menu to open, reveal or copy them.",
      "A side chat (/btw or Ctrl+J) for quick questions that don't interrupt the session.",
      "Comments on diff lines, sent together with Ctrl+Enter, and a review card with \"Fix this\" and \"Walk in diff\".",
      "Auto-merge and auto-fix for each pull request.",
      "Sessions in their own worktree, copying the files listed in .worktreeinclude.",
      "An editor in the Files panel that saves as you type.",
      "Saved environments with variables for each session.",
      "Import a Claude Code CLI session with /resume.",
      "Export the app's logs to a zip for support.",
      "Agents can list, read, message, rename and archive your other sessions.",
    ],
    improved: [
      "Notifications name the session and open it when clicked.",
      "The permission mode is remembered for each project folder.",
      "Ctrl+O switches the transcript between normal, reasoning and detailed views.",
      "launch.json supports env, autoPort and ${workspaceFolder}.",
      "Help lists each command once, with shorter descriptions.",
      "Tooltips stay inside the window.",
    ],
    fixed: [
      "The built-in browser belongs to each session alone: a model using the browser in one session no longer shows its pages (your mail, say) in another session or project.",
      "Deleting or archiving a session with uncommitted changes names those files before you confirm.",
      "Windows shows the current Nyxs logo in notifications instead of an old cached one.",
    ],
  },
  {
    version: "0.8.28",
    date: "October 27, 2026",
    improved: [
      "Websites in the built-in browser follow the app's light or dark theme, switching live as you change it and opening in the right one from the start.",
      "Each chat keeps its own browser page alive when you switch between sessions.",
      "The browser only offers the current project's dev servers.",
    ],
    fixed: [
      "A session that merges or reviews someone else's pull request shows that PR's icon in Recents again.",
      "Commands that only mention \"git push\", such as a search, no longer link a session to a branch.",
      "The title bar's menu shows whole over a page open in the browser.",
    ],
  },
  {
    version: "0.8.27",
    date: "October 26, 2026",
    improved: [
      "Picking an element in the built-in browser gives the page its clicks back; the arrow button or Ctrl+Shift+S picks the next one.",
    ],
    fixed: [
      "Pressing Tab on a suggested message types the whole message, not the shortened preview ending in \"…\".",
      "Two elements of a page that look alike, such as two fields of a dialog box, can both be added to the same message.",
    ],
  },
  {
    version: "0.8.26",
    date: "October 26, 2026",
    added: [
      "Several accounts per agent: Claude Code, Codex CLI and Grok CLI keep every account you sign in to, and you switch between them from Settings › Providers. Add account signs in without touching the one in use.",
      "Devin and OpenCode join the coding agents you can connect and chat with on your own account.",
      "Coding agents install in the background with one click, with no terminal window, and you can cancel an install.",
      "Each agent's account shows its email, its plan and how much of its limits you've used, with Grok's and Antigravity's limits too.",
      "The built-in browser has favorites: a star in the address bar saves the page, and a bar under it opens the ones you saved.",
      "A local server that Nyxs didn't start (from a terminal or another app) can be stopped from the browser's list of servers.",
      "Tables in the chat are drawn as a table, a side-by-side comparison or a list, whichever reads best for what they hold.",
    ],
    improved: [
      "Settings › Providers lists the coding agents first, each with its version and a switch that connects it.",
      "Providers open instantly with what Nyxs last knew about them and update quietly, without loading spinners every time.",
      "The Settings window is larger, and the provider list wider.",
      "A page open in the built-in browser darkens under a dialog like the rest of the app, title bar included.",
      "The window's close button reaches the corner, without the thin border around the window (Windows).",
    ],
    fixed: [
      "An agent CLI installed or signed in from a terminal while Nyxs was open is recognized without restarting Nyxs.",
    ],
  },
  {
    version: "0.8.25",
    date: "October 25, 2026",
    improved: [
      "Settings › Providers lists every provider on the left with a search box, and shows the one you pick on the right with its account, its models and the button to connect or disconnect it.",
      "A provider's models are switched on and off with the same switches as in Manage models, show by name only, and refresh on their own, so there is no reload button anymore.",
      "Going back to a provider in Settings shows its status right away instead of checking its CLI, and Claude Code's latest version, every time.",
      "Error messages from Nyxs itself, such as a CLI that isn't installed, a file that can't be opened or a server that doesn't answer, appear in your language.",
      "Every dialog works the same way: Escape closes only the top one, the keyboard stays inside it, and it shows correctly over a page open in the built-in browser.",
      "Reverting a whole session asks and reports in a Nyxs dialog, in your language, instead of a system pop-up.",
      "Links you open from the chat go straight to the built-in browser, without a list of allowed sites to manage.",
    ],
  },
  {
    version: "0.8.24",
    date: "October 25, 2026",
    added: [
      "The background tasks panel shows what each sub-agent is writing and which tools it is using, live, and you can stop one or all of them without stopping the conversation.",
    ],
    improved: [
      "Manage models has a tab per provider, like the model picker, and refreshes every provider's models on its own when it opens.",
      "A video in the built-in browser keeps playing around Settings instead of freezing while Settings is open (Windows).",
      "The folder menu and the confirmation dialogs are more compact, with tighter corners.",
      "Antigravity opens pages in Nyxs' built-in browser instead of your system browser, and offers only the reasoning levels each of its models accepts.",
    ],
    fixed: [
      "A terminal window no longer flashes up when Nyxs opens or you switch provider: Antigravity CLI's updater now runs hidden (Windows).",
      "Antigravity keeps the built-in browser when an installed Nyxs and a development build are open at the same time.",
      "Typing in the model picker's search works right after using the built-in browser.",
    ],
  },
  {
    version: "0.8.23",
    date: "October 24, 2026",
    added: [
      "Connect Grok CLI, Antigravity CLI, Cursor CLI and Codex CLI in Settings › Providers and chat with them on your own account, just like Claude Code.",
      "Connect DeepSeek Harness, DeepSeek's own coding agent, with your DeepSeek API key.",
      "Nyxs finds these CLIs when they're already installed, and installs one or opens its sign-in from Settings when it isn't.",
      "These agents can use the built-in browser, ask before running commands or changing files under your permission rules, and ask you questions with options.",
      "The context meter shows the plan limits Antigravity and Codex report.",
      "Browser tabs show each page's icon as soon as it starts loading.",
      "Rewinding to a message asks what to restore: the code, the conversation or both, and shows how many files would change.",
    ],
    improved: [
      "The model picker groups models by provider, and its search stays within the provider you're on.",
      "Reasoning effort is chosen right under the model in the picker, with only the levels that model offers.",
      "Model names that come with a lab prefix, such as minimaxai/minimax-m3.1-flash, show without it.",
      "The built-in browser is on by default.",
      "Commands that use npm, npx or pnpm run even when Windows blocks PowerShell scripts.",
    ],
    fixed: [
      "Codex CLI installs from Settings even when Windows blocks PowerShell scripts.",
    ],
  },
  {
    version: "0.8.22",
    date: "October 23, 2026",
    added: [
      "The agent can find things on a page by their text, fill a whole form in one go, chain several browser steps in one call, click a point of a screenshot (a canvas, a map) and zoom into part of it.",
    ],
    improved: [
      "The agent works the built-in browser in fewer steps: every click or keystroke tells it what changed on the page, and opening a page comes back with what it shows.",
      "The agent's references to page elements keep working while the page redraws them, and its page reads stay short by showing what is on screen.",
      "Before clicking, the agent checks that nothing covers the element, such as a cookie banner, and says what is in the way.",
      "The agent drives websites in the built-in browser faster.",
      "Sub-agents that run in parallel merge their work back one at a time, without conflict markers, and a run that can't be merged keeps its changes aside.",
      "Sub-agents start even when the project has git hooks, such as husky or lint-staged.",
      "Web search works with every provider, free and without a key.",
      "Asking about a link or a YouTube video reads that page directly instead of searching for its address.",
      "Settings is simpler: Hooks is gone, and Billing and Usage are hidden for now.",
    ],
    fixed: [
      "The views panel keeps its width after you minimize and restore the window.",
      "The browser page goes back to its place when you leave the maximized panel, instead of staying over the chat.",
    ],
  },
  {
    version: "0.8.21",
    date: "October 23, 2026",
    added: [
      "Theme presets in Settings › General, under Appearance: Default, Catppuccin, Gruvbox Material, One Light and Solarized for light mode; Default, Catppuccin, Dracula, Gruvbox Material, Monokai, One Dark Pro, Tokyo Night, Solarized and Vesper for dark mode.",
      "Tune any theme's background, text and accent colors with a color picker or a hex code; the whole app follows, and each mode keeps its own choice.",
    ],
    improved: [
      "A session at work in the sidebar shows a terminal-style dot spinner, and its title shimmers.",
      "The minimap and the jump-to-end button take you there at once instead of scrolling through the chat.",
      "The chat text keeps a little room from the minimap when the window is narrow.",
    ],
  },
  {
    version: "0.8.20",
    date: "October 23, 2026",
    added: [
      "Highlight text in the chat: select it and pick a color next to Reply. Highlights stay with the chat, and selecting highlighted text again lets you remove it.",
      "A minimap of your messages along the right edge of the chat: hover a tick to preview the message, click it to jump there. A turn with something highlighted shows its tick in that color.",
      "Shell commands in a reply get Run and Copy buttons: Run starts the command in a shell of its own and shows its output right under it, and \"Open in terminal\" moves that shell into the Terminal panel.",
    ],
    improved: [
      "The status line under a working reply has its own animation for subagents, web searches, shell commands, background work, compacting and retries.",
      "The status line shows when Claude Code is compacting its session or waiting to retry a request, including while it waits out the usage limit.",
      "Command blocks in the chat are colored like a terminal, with the program in each command standing out from its arguments, and command output keeps its colors.",
      "The status line's clock counts tenths of a second.",
    ],
  },
  {
    version: "0.8.19",
    date: "October 23, 2026",
    added: [
      "A round button above the message box jumps back to the end of the chat; it shows once you scroll up a bit.",
      "Pick several elements in the browser for the same message: the picker stays on after each click and every element gets its own chip.",
    ],
    improved: [
      "A reply that edited files ends with a card listing each file, its folder and its own +/- count, plus \"View all\" with the totals; click a file to open the changes panel right at it.",
      "Each session keeps its own unsent message: switching sessions no longer carries what you were typing into the other one, and it is still there when you come back.",
      "The sessions list notices sooner when a pull request is merged or closed, and checks again as soon as you come back to the app.",
    ],
    fixed: [
      "Line counts in the chat match the changes panel: unchanged lines the model quotes around an edit no longer count as added and removed, and the files card no longer adds up earlier turns.",
    ],
  },
  {
    version: "0.8.18",
    date: "October 23, 2026",
    added: [
      "A visual in the chat has a ⋯ menu to copy it as an image or download it as HTML, and a button to show it in a side panel.",
      "Buttons inside a visual can send a message to the chat for you, like \"Apply this one\".",
    ],
    improved: [
      "Visuals in the chat look like part of the app: they use its colors, font and dark mode, and come as one visual with every option labeled and the explanations in the reply.",
      "The git bar finds your pull request even when the repo belongs to another of your GitHub CLI accounts, without switching accounts.",
      "The git bar notices on its own when a pull request's checks run again or the pull request is merged or closed.",
      "Tighter corners on the git bar, the side panel views, the terminal's buttons and the chat visuals.",
      "Tool chips in the chat no longer show a tooltip with the file path or command.",
    ],
    fixed: [
      "The git bar goes away once everything is pushed: files that were only touched or had their line endings converted no longer count as changes, and they don't inflate the +/- count.",
    ],
  },
  {
    version: "0.8.17",
    date: "October 22, 2026",
    added: [
      "A bar above the message box shows the project, the branch and how many lines it adds and removes; click the numbers to open the changes panel.",
      "A \"Create PR\" button in that bar commits what's pending, pushes the branch and opens the pull request.",
      "With a pull request open, the bar shows base → branch, a CI chip with the checks in progress, passed, failed and skipped, and a \"View PR\" button.",
      "Several side views can be open at once: two stack, a third opens a second column and a fourth makes a 2×2 grid, with draggable dividers and a maximize button on each view.",
      "Ask to see how something would look, or for design ideas, and the agent draws live mockups right in the chat, with a Preview / Code switch. Claude Code models do it too.",
    ],
    improved: [
      "The pull request command is now /create-pr.",
      "Slash commands show in the link color, both in the message box while you type and in the chat.",
    ],
  },
  {
    version: "0.8.16",
    date: "October 22, 2026",
    improved: [
      "Menus are more compact, with tighter corners: permission mode, effort, model picker, context and usage, the changes panel's options, the browser's servers and options, and the title bar's ⋮ menu.",
      "Claude Code's plan limits show up right away: they are fetched as soon as a Claude Code model is in use, and the last reading is kept across restarts.",
      "Nyxs 2.0 is no longer offered in the model picker.",
    ],
    fixed: [
      "Models from other providers can now open the Claude Code memories listed in their prompt, not just see the index. The memory folder is readable but never writable.",
      "The context panel shows a Claude Code model's real window (1M where it applies) instead of 200k, also after the chat's process exits or the app reloads.",
      "The detailed context breakdown appears for every Claude Code chat: when its process has exited, the session is measured read-only, without sending or saving anything.",
      "Estimated cost shows for Claude Code chats, priced at the API rates of the model behind the alias.",
    ],
  },
  {
    version: "0.8.15",
    date: "October 22, 2026",
    added: [
      "Models from other providers now follow the memories Claude Code saves for the project: they get the memory index and open each memory when it matters.",
    ],
    fixed: [
      "Models with native vision get your images again instead of a text description: Nyxs now checks each model's real capabilities (from models.dev) instead of guessing from its name, so models like DeepSeek V4.1 Flash, Kimi K2.5, Gemma 3, Mistral Medium and Qwen 3.5 Plus see attachments, screenshots and images they read.",
    ],
  },
  {
    version: "0.8.14",
    date: "October 22, 2026",
    improved: [
      "A session's status is back at the start of its row: the grey dot when idle, the wave while working, the orange dot when it needs you, or its pull request icon.",
    ],
    fixed: [
      "The sidebar's divider line no longer crosses the update card or the sidebar's menus.",
    ],
  },
  {
    version: "0.8.13",
    date: "October 22, 2026",
    improved: [
      "The sidebar sits flush against the window edge, with a single divider line that runs the full height of the window.",
      "Search is now a search box at the top of the sidebar.",
      "Sidebar rows share the same height and left edge, and a session's status (working, waiting for you, pull request) shows on the right, next to its time.",
      "Less space between Recents and the project folders.",
      "Sidebar menus are solid white with tighter corners, and the Organize recents menu opens outward like the folder and session menus.",
      "The element picker in the browser highlights in blue instead of orange.",
      "The Chat / Code switch is gone from the title bar: Nyxs is all Code for now.",
      "Dispatch no longer has a Beta label, and hovering a project folder no longer shows its path.",
    ],
  },
  {
    version: "0.8.12",
    date: "October 22, 2026",
    added: [
      "Annotate pages in the browser: with the element picker on, a toolbar lets you draw with a pencil, shapes (line, arrow, rectangle, ellipse, numbered steps) and text, then add the screenshot to the chat.",
      "A picked element shows a card when you hover it: a screenshot of its area, its tag and text, and on demand its selector, computed styles, HTML and siblings. All of it goes to the model too.",
      "Prompt suggestions: after each reply the message box suggests what you might send next; press Tab to use it (Settings → General).",
      "Ctrl+Shift+S turns the element picker on and off.",
    ],
    improved: [
      "Settings opens as a dialog over the app, with a search box and an icon for each section.",
      "The browser's server list shows which servers are running: click one to open it, or stop it with its red button. A new tab also spots servers started from a terminal.",
      "Starting a dev server from the browser is much faster, and when it fails you see why, with its last lines of output.",
      "Agents moved to the ⋮ menu of the title bar, and the panel button above the chat is gone.",
      "Open panels are highlighted in blue in the title bar.",
      "What's new only shows on sessions without messages.",
      "The address bar is left-aligned, and the element picker has a new cursor icon and a tooltip that explains it.",
      "The Fork button explains what it does.",
    ],
    fixed: [
      "Starting a server from the browser no longer gets stuck when its port is taken or it crashes.",
      "Reloading the app no longer shows an open website on top of the splash screen.",
      "Settings no longer shows up behind an open website for a moment.",
    ],
  },
  {
    version: "0.8.11",
    date: "October 21, 2026",
    added: [
      "Tool access mode (Settings → Nyxs Code): load connector tools only when needed, or have them all loaded from the start.",
      "A Proactive output style: the agent works autonomously and asks fewer questions.",
    ],
    improved: [
      "The Maximize button of the preview, changes and background tasks panels hides the chat so the panel takes the whole width; the same button brings the chat back.",
      "The preview panel can be dragged wider: the chat now narrows down to 380 px.",
      "Output style is a dropdown at the top of Settings → Nyxs Code, and like tool access mode it applies to new sessions, so a session in progress keeps its prompt cache.",
    ],
    fixed: [
      "/compact really compacts Claude Code sessions now, using Claude Code's own /compact.",
      "The context ring updates as soon as /compact finishes, and goes down after an automatic compaction in the middle of a reply.",
      "/compact says when it fails instead of failing silently, and no longer re-summarizes only the previous summary in short conversations.",
      "On macOS, the arrow keys, Home, End and Delete no longer type strange characters into text fields, such as when renaming a session.",
      "Option+Left/Right moves the cursor by word inside text fields again, instead of going back and forward in the app.",
    ],
  },
  {
    version: "0.8.10",
    date: "October 21, 2026",
    added: [
      "The sidebar can be resized: drag its right edge, double-click it for the default width.",
    ],
    improved: [
      "Each project keeps its own terminals: switching to a session in another project no longer stops a dev server running in the terminal.",
      "Queued messages show their images and file names instead of a bare attachment count.",
    ],
    fixed: [
      "A Claude Code session could stay \"working\" forever after a queued message that was only an image; it now carries on, and never waits more than 20 seconds for a message Claude Code doesn't take.",
      "The quick prompt window no longer opens by itself after an update.",
      "Sessions no longer show a merged or open pull request they never pushed, and are no longer archived because of one.",
      "Session titles are generated again.",
    ],
  },
  {
    version: "0.8.9",
    date: "October 21, 2026",
    added: [
      "Recents are grouped by project folder: you see at a glance where you're working, folders can be collapsed, and each one has a + to start a session right there.",
    ],
    improved: [
      "New versions show up while the app is open: Nyxs checks every half hour and when you come back to the window, instead of only at start-up.",
      "After an update, Nyxs reopens on the monitor it was on, with the same size and position.",
    ],
    fixed: [
      "Nyxs could freeze while a Claude Code session was busy: messages to Claude Code and keystrokes to the terminal no longer wait for the other side to read them.",
      "Closing a terminal or stopping a reply no longer holds the window while their processes are being ended.",
    ],
  },
  {
    version: "0.8.8",
    date: "October 21, 2026",
    added: [
      "Reloading the app no longer stops your work: terminals and the servers in them keep running, the browser keeps its pages as they were, Claude Code sessions carry on and their reply is rebuilt, and sessions with other models pick the task up again on their own.",
      "Several terminals as tabs: Ctrl+Shift+` opens a new one, and closing a terminal that still runs something asks first.",
      "Nyxs keeps the Claude Code CLI up to date by itself.",
    ],
    improved: [
      "Workflows now show in Background tasks, together with the other running work.",
      "The browser's Servers and settings menus open at once, without the page blinking.",
      "Comments are now allowed in the codebase's style guide.",
    ],
    fixed: [
      "The Claude Code login no longer expires every day: Nyxs renews it from a single process and never stops one halfway through a renewal.",
      "Opening a session in Recents no longer moves it to the top; only new activity does.",
      "Command output in Background tasks and in the chat no longer shows raw color codes.",
      "Closing a terminal now also stops the programs started from it, instead of leaving them holding their port.",
    ],
  },
  {
    version: "0.8.7",
    date: "October 20, 2026",
    added: [
      "Documents you attach now reach the model: text files are read in full, and PDFs and other files are saved so the agent can open them. The document card stays on your message across sessions and restarts.",
    ],
    improved: [
      "On Windows, Nyxs is now signed by a verified publisher.",
      "Sub-agents can take up to 40 steps for bigger tasks (configurable with generation.subagentMaxSteps), and always hand back a final report.",
    ],
    fixed: [
      "Windows Defender no longer flags Nyxs as a threat because of how it started its PowerShell host and launched detached programs.",
      "A parallel Workflow now runs every item instead of silently dropping those past the agent limit, and no longer hangs when there are more items than agents.",
      "After attaching a file you can type right away, without clicking the message box first.",
    ],
  },
  {
    version: "0.8.6",
    date: "October 20, 2026",
    fixed: [
      "On Mac, Nyxs no longer asks for your Keychain password over and over at startup: all its secrets now live in a single Keychain item, so it asks at most once per launch. Choose \"Always Allow\" to stop the prompt until the next update.",
    ],
  },
  {
    version: "0.8.5",
    date: "October 20, 2026",
    added: [
      "Messages you send while the agent is working now show in the chat as queued bubbles, and reach the model at the next natural pause instead of waiting for the whole reply. \"Send now\" gets it read as soon as possible.",
      "Your messages show a read receipt once the model has read them.",
      "Each session in the recents list shows its pull request status with a coloured icon: open, draft, merged or closed.",
    ],
    improved: [
      "The composer no longer shows extra queue and interrupt buttons while the agent works: press Enter to queue a message, Ctrl+Enter to interrupt and send.",
    ],
    fixed: [
      "The feedback dialog no longer closes, losing what you typed, when you click outside it.",
    ],
  },
  {
    version: "0.8.4",
    date: "October 20, 2026",
    added: [
      "Nyxs's own agent now wakes up when a command it left running in the background finishes, even if you are in another chat, and carries on with what it planned.",
      "The Background tasks panel has a new look: compact rows showing how long each task ran, collapsible groups, and the command and its output one click away.",
    ],
    improved: [
      "A finished background task now shows up inside the reply's activity summary, and its title opens that task in the panel.",
      "Finished tasks are folded by default, and each session remembers whether you unfolded them.",
    ],
  },
  {
    version: "0.8.3",
    date: "October 19, 2026",
    added: [
      "Claude Code's background tasks (commands left running, monitors) now show up in the Background tasks panel, with their status and output.",
    ],
    fixed: [
      "When a background task finishes, Claude Code's follow-up now appears in its chat and can keep working, instead of being blocked as if nobody were there.",
      "If no chat can show that follow-up, its actions follow the session's permission mode rather than being denied.",
      "Claude Code stays running while it has background tasks in progress, so it hears back when they finish even if the session sits idle for hours.",
    ],
  },
  {
    version: "0.8.2",
    date: "October 19, 2026",
    added: [
      "Meet the Nyxs raccoon: it waits on the message box of every new session, pulls out its laptop to type for a moment, and steps aside once you send your first message.",
      "A new app icon and logo.",
    ],
    improved: [
      "The recent sessions list is more compact, so more of your sessions fit at a glance.",
    ],
    fixed: [
      "Undoing a turn now reverts every command the agent ran, even when it ran several at the same time.",
      "Undoing a turn no longer reverts what you or another agent changed while a command was running in the background.",
    ],
  },
  {
    version: "0.8.1",
    date: "October 19, 2026",
    improved: [
      "The page in the built-in browser stays visible while you resize the panel, and shows a still image while a menu or the server list is open, instead of going blank.",
      "Long sessions are steadier: when the agent summarizes earlier work in the middle of a turn, it no longer treats summarized files as still in view.",
    ],
    fixed: [
      "Undoing a turn no longer reverts changes made meanwhile by you or by another agent in the same folder; it only undoes what the agent's own commands changed.",
    ],
  },
  {
    version: "0.8.0",
    date: "October 19, 2026",
    added: [
      "Fork a conversation from any reply to try another direction without losing the original.",
      "The context meter shows what the session has cost so far and how much was read from cache.",
      "Undoing a turn now also restores files changed by commands, not only by edits.",
      "The agent can search the whole conversation, including parts summarized to save space.",
      "A new verify agent works out how to build and test your project and checks a change before it's called done.",
      "Optional auto-formatting after each edit (prettier, biome, ruff, gofmt…) with format.enabled in settings.",
      "Run Nyxs from a terminal: app -p \"task\" --format json streams the agent's work as JSON lines.",
    ],
    improved: [
      "Much better use of the prompt cache: long sessions re-send far fewer tokens, so they are cheaper and faster.",
      "Long conversations are summarized while the agent works, and the summary keeps tool results, file paths and decisions.",
      "Real context window sizes and prices for many more models.",
      "Long web pages are read by a smaller model that returns only what was asked.",
      "Edits succeed more often when the indentation or spacing in the request doesn't match the file exactly.",
      "Instructions in AGENTS.md or NYXS.md inside subfolders are picked up when the agent works there, plus a personal ~/.nyxs/NYXS.md.",
      "Plan mode keeps read-only shell commands available.",
    ],
    fixed: [
      "The agent no longer repeats the same tool call over and over.",
      "Malformed or misnamed tool calls are repaired instead of failing.",
      "A stopped reply keeps the work it had done, so the next message continues from there.",
      "Permission rules in permissions.ask are applied.",
    ],
  },
  {
    version: "0.7.8",
    date: "October 19, 2026",
    added: [
      "Drag and drop files anywhere in the window to attach them to your message.",
    ],
    improved: [
      "Each session keeps its own side panel and browser tabs, so switching between projects no longer carries over another session's preview.",
    ],
    fixed: [
      "On macOS, voice dictation now asks for microphone access instead of failing silently.",
    ],
  },
  {
    version: "0.7.7",
    date: "October 19, 2026",
    added: [
      "Pink theme: pick it in Settings › General › Appearance, next to Light and Dark.",
    ],
  },
  {
    version: "0.7.6",
    date: "October 19, 2026",
    added: [
      "Claude Code keeps you posted: when a background task it left running finishes (a deploy, a CI run, a long command), its follow-up shows up in the chat instead of getting lost.",
    ],
    fixed: [
      "The model now answers in the language of your latest message, even when the app is set to another language.",
    ],
  },
  {
    version: "0.7.5",
    date: "October 19, 2026",
    fixed: [
      "Settings, dialogs and menus are no longer hidden behind a page open in the browser: the page steps aside while they're open.",
    ],
  },
  {
    version: "0.7.4",
    date: "October 19, 2026",
    fixed: [
      "Clicking Reply on selected text opens the reply box instead of closing it right away.",
      "Reloading the app no longer leaves an old browser page floating over the chat.",
    ],
  },
  {
    version: "0.7.3",
    date: "October 19, 2026",
    added: [
      "Reply to part of a message: select text in the chat, click Reply and send a message that quotes it.",
      "The element picker now works on websites and local servers open in the browser.",
    ],
    fixed: [
      "Each session keeps its own model and permission mode, so switching between sessions no longer changes them, and new sessions start with the permission mode you picked last.",
      "Local servers in the browser open at their real address, so apps whose server only accepts their own origin (CORS) can connect again.",
      "When you stop a server, its page closes and the browser shows the server list again.",
    ],
  },
  {
    version: "0.7.2",
    date: "October 19, 2026",
    added: [
      "Claude Code now offers every model your plan can pick, including earlier generations such as Opus 5, Opus 4.8 and Sonnet 4.6, not just the current four.",
      "Settings tells you when your Claude Code CLI is out of date and updates it for you, so new models show up as soon as Anthropic ships them.",
    ],
    fixed: [
      "Manage models: when several providers are connected, each one keeps its own model list instead of overwriting the others while they load.",
    ],
  },
  {
    version: "0.7.1",
    date: "October 18, 2026",
    fixed: [
      "On macOS and Linux, the preview now loads your dev server and HTML files.",
      "Typing an address like localhost:3000 in the browser opens your local server instead of looking for a file.",
      "On macOS, the window has the native close, minimize and full-screen buttons, and the green one goes full screen.",
    ],
  },
  {
    version: "0.7.0",
    date: "October 18, 2026",
    added: [
      "Agent in the browser: the agent can open pages in the built-in browser, read them, click, type, scroll and take screenshots, both on your dev server and on websites.",
      "Keep computer awake: a switch in the title bar's ⋮ menu stops your computer from sleeping while Nyxs works, until you turn it off or close the app.",
      "Model logos: models from a custom provider show their lab's logo, such as Qwen, DeepSeek, Llama, GLM or Kimi.",
    ],
    improved: [
      "Effort for Claude Code: the effort menu offers only the levels each model supports, marks the one Claude Code recommends, and hides itself for models without effort.",
      "Background tasks and plan view: they now open from the ⋮ button in the title bar.",
      "Faster menus: every menu opens instantly, and the model menu shows just the model names.",
      "Browser panel: websites stay visible while you resize the panel, and each tab keeps its page loaded in the background.",
    ],
  },
  {
    version: "0.6.0",
    date: "October 18, 2026",
    added: [
      "Tabs in the built-in browser: open a new one with + or Ctrl+T. Each tab keeps its own address and back/forward history.",
      "A browser settings menu (⋮): open the page in your default browser, copy its URL, save a screenshot, open an HTML file, preview at mobile, tablet or desktop size, choose how cookies are kept, manage allowed sites and clear browsing data.",
      "Servers from .claude/launch.json: the browser lists them and starts them in the right folder. A new servers menu shows which ones are running and stops them.",
      "A new Changes panel replaces the Review tab. It lists every changed file with colored change bars and a file tree, and opens quickly even for large diffs.",
      "Terminal, browser, files and What's new buttons in the title bar, with shortcuts: Ctrl+` for the terminal, Ctrl+Shift+B for the browser and Alt+←/→ to go back and forward.",
    ],
    improved: [
      "Several edits to the same file show up as one card, and the chat uses new colors with a softer, more compact bubble for your messages.",
      "The terminal and the browser keep running in the background when you switch views or close the panel.",
      "Links in the chat open in the built-in browser. You can turn this off from the browser menu.",
      "The Code / Chat switch moved to the title bar, and the Cowork section is gone.",
      "Tooltips show keyboard shortcuts and have softer corners.",
    ],
    fixed: [
      "The Changes panel no longer misses files when the diff is large.",
      "Ctrl+` opens the terminal on Spanish and other keyboard layouts.",
      "Launch servers with a quoted program path or their own working folder now start.",
    ],
  },
  {
    version: "0.5.0",
    date: "October 18, 2026",
    added: [
      "See your Claude plan usage: click the context ring to see what fills the context window and, with the Claude Code provider, your account's 5-hour and weekly limits and when they reset.",
      "A file explorer in the Files panel: browse the project tree with icons for each file type and read any file with line numbers and syntax highlighting.",
      "Dictate with the microphone: tap to start and tap again to transcribe, or hold it while you talk. A live level meter shows it is listening, Enter sends what you said, and right-click picks the microphone.",
      "Shell commands keep their full output in a log the assistant can read, and programs it starts in the background are cleaned up when they should be.",
    ],
    improved: [
      "A cleaner composer: folder, permission mode, model, effort and context sit under the input, the send button only appears when there is something to send, and the stop button shows its Esc shortcut.",
      "Questions and permission requests use a new compact card that you can answer from the keyboard.",
      "Permission modes are now Auto, Manual, Accept edits, Plan and Skip permissions, in that order.",
      "Model names show their provider's logo, and the context ring knows each Claude Code model's real window from the start of a chat.",
      "A blue accent, the Inter font built in, and dark tooltips across the app in light mode.",
      "Commands run in a persistent PowerShell session, so they start faster and report errors as plain text.",
    ],
    fixed: [
      "Git failures show their real cause, and new files appear in the diff panel.",
      "Closed or crashed sessions no longer leave PowerShell processes that re-run their last command.",
      "The labels under the input line up with each other.",
    ],
  },
  {
    version: "0.4.0",
    date: "October 16, 2026",
    added: [
      "Use your own Claude Pro or Max plan: the new Claude Code provider runs the official Claude Code CLI with your account. Connect it in one click from Settings → Providers (it installs Claude Code or signs you in through Anthropic's own page if needed), then pick any model your plan offers, including specific versions like Opus 4.8.",
      "Review the assistant's edits before keeping them: accept or reject each file, or each change inside a file, from the new Review tab.",
      "Queue messages while the assistant works: they go out in order when it finishes, and Ctrl+Enter interrupts and sends right away.",
      "Local MCP servers (the ones started with a command, like npx servers) now run inside Nyxs instead of being skipped, with a live status for each connector.",
      "Quick window, search across past sessions, and find-in-chat.",
    ],
    improved: [
      "A live status line shows what the assistant is doing (thinking, searching, writing), and finished steps fold into a single \"Worked for Xs\" line.",
      "Safer projects: settings, hooks and MCP servers that come with a project only apply after you trust them, and file access stays inside the folders you opened.",
      "More reliable shell commands: big outputs no longer hang, stopping kills everything the command started, and partial output is kept on timeout.",
      "Search and project indexing respect .gitignore, and secret files like .env are never sent for indexing.",
    ],
    fixed: [
      "Claude models now actually see images the assistant opens from your project.",
      "Esc no longer stops the assistant when you only meant to close a menu or dialog.",
      "Headings, quotes and nested lists in replies render correctly.",
    ],
  },
  {
    version: "0.3.7",
    date: "September 4, 2026",
    added: [
      "MiniMax over the Anthropic protocol is available as its own provider, with prompt caching for cheaper, faster follow-up turns.",
      "Each Google account now keeps its own conversations and settings, so switching accounts no longer mixes your work together.",
    ],
    improved: [
      "Noticeably faster replies: project context, MCP tools and git state are cached and refreshed in the background instead of being rebuilt before every message.",
      "Conversations are saved one file per chat and loaded on demand, so a long history no longer slows down startup or every save.",
    ],
    fixed: [
      "Custom providers on a local network address (for example a vLLM server at http://10.0.0.5:8000) no longer fail to load models with \"url not allowed on the configured scope\".",
    ],
  },
  {
    version: "0.3.5",
    date: "June 18, 2026",
    improved: [
      "Cleaner chat: a model's reasoning shows while it's thinking and tucks itself away once it moves on, so finished steps don't pile up.",
      "A burst of file reads now collapses into a single line instead of flooding the conversation.",
      "A typing cursor follows the live text and a clear \"Generating…\" state shows while the model is writing a file, so a slow model no longer looks frozen mid-sentence.",
    ],
    fixed: [
      "Large files no longer get cut off mid-write: the output-token limit is higher by default and adjustable (settings.json → generation.maxOutputTokens) for models that write big files in one go.",
    ],
  },
  {
    version: "0.3.4",
    date: "June 18, 2026",
    added: [
      "The assistant can now open image files (screenshots, mockups, diagrams) and actually see them on vision-capable models — just point it at the image.",
    ],
    improved: [
      "Vision-capable models from more providers (MiniMax-M3, Qwen-VL, Llama 4 and others) now see your attached images natively instead of via a text description.",
      "Sharper, safer file work: searches can return surrounding context in one step, and the assistant won't overwrite a file it hasn't read or that changed on disk underneath it.",
      "Cleaner live preview: Next.js projects no longer throw a hydration error in the in-app preview.",
    ],
    fixed: [
      "No more phantom \"Cannot find module\" errors: the assistant stops flagging — and trying to \"fix\" by installing packages or bumping versions — modules that simply aren't installed yet, and refreshes its checks after you run an install.",
    ],
  },
  {
    version: "0.3.3",
    date: "June 17, 2026",
    added: [
      "MiniMax provider: connect MiniMax directly with your API key and pick from its M-series reasoning models (M3, M2.5 and more).",
      "Live reasoning: a model's thinking now streams as it happens in its own collapsible block — with a separate block for each thinking phase instead of one big lump.",
    ],
    improved: [
      "Effort selector now controls how deeply MiniMax models reason, just like it does for other reasoning models.",
      "Smoother replies: after a model finishes thinking, its answer now streams in gradually instead of popping in all at once.",
      "Tidier questions: the multiple-choice prompt is more compact and lines up with the chat instead of stretching across the screen.",
      "Calmer notices: a recoverable tool hiccup now shows as a subtle note rather than an alarming red error box.",
    ],
    fixed: [
      "Reading PDFs now works on models without native PDF support — the text is extracted locally, so the assistant no longer stalls after opening a PDF.",
    ],
  },
  {
    version: "0.3.1",
    date: "June 5, 2026",
    added: [
      "Speed meter: each reply now shows tokens-per-second, so you can tell at a glance how fast a model or provider is actually streaming.",
      "Live write progress: creating a large file now shows its size, line count and elapsed time as it streams — the chat never looks frozen.",
    ],
    improved: [
      "Effort selector: it now controls reasoning for GLM and Kimi models — set it to Low and they answer immediately instead of thinking first, so they feel much faster.",
      "Smoother streaming: powerful models that used to deliver text in bursts now flow evenly instead of stuttering.",
      "Cleaner web output: large pages are split into separate index.html, styles.css and script.js files instead of one giant inline file.",
    ],
    fixed: [
      "Accented characters and ñ no longer get corrupted into � when a model writes files through the shell on Windows.",
      "A model's internal reasoning no longer leaks into the chat — it stays in the collapsible reasoning area, even for models that format it loosely.",
      "Large file writes no longer fail or loop on malformed-JSON or missing-path errors.",
      "Out-of-credit and quota-exceeded errors now stop immediately with a clear message instead of retrying pointlessly.",
    ],
  },
  {
    version: "0.3.0",
    date: "June 4, 2026",
    added: [
      "Archived sessions: sessions whose pull request was merged or closed tuck away on their own, and you can reopen or unarchive them anytime from a dedicated list.",
      "Richer preview: real websites that used to refuse to load (YouTube and others) now open in a native preview, not just local files and dev servers.",
      "Filter your Recents to quickly find the session you're after.",
    ],
    improved: [
      "Faster replies: the app now loads a session's context in parallel, so the model starts answering noticeably sooner each turn.",
      "Buttery-smooth output: large generations (a full HTML page, big files) stream without the lag and stutter they used to cause.",
      "The Changes and Files panels refresh on their own the moment a file changes — by you or the agent — no need to hit reload.",
      "The sidebar now reflects each session's state at a glance (running, waiting on you, idle).",
    ],
    fixed: [
      "Models served through OpenAI-compatible providers (Llama, Qwen and similar) no longer fail with a \"single tool-calls\" error mid-task.",
      "A glitch in one panel no longer blanks the whole app — it now recovers gracefully and tells you what happened.",
    ],
  },
  {
    version: "0.2.9",
    date: "June 3, 2026",
    added: [
      "Workflows: the agent can orchestrate many sub-agents to tackle big tasks in parallel, with live progress in a dedicated view.",
      "Git tools: the agent now reads your repo directly — status, diff, log and blame — for sharper, repo-aware help.",
      "Keyboard shortcuts: press Ctrl+/ to see them all, plus Ctrl+, for settings, Ctrl+N for a new session, and quick panel toggles.",
    ],
    improved: [
      "The command list (/help) now opens in a tidy modal instead of cluttering the chat.",
      "Connecting a provider is simpler — the base URL is preset for known providers and only editable for custom ones.",
    ],
    fixed: [
      "API-key fields no longer show a duplicate \"reveal\" eye on Windows.",
      "Removed a duplicate \"General\" entry from the settings sidebar.",
    ],
  },
  {
    version: "0.2.8",
    date: "June 3, 2026",
    added: [
      "Terminal: a real interactive PowerShell shell inside the app, with colors, line editing and interactive CLIs.",
      "Doctor: a /doctor health screen showing your version, workspace, models, API keys and MCP servers at a glance.",
    ],
    improved: [
      "Diagnostics: after the agent edits a file it runs your linter and gets the real errors back so it self-corrects.",
      "Grouped views: bursts of reads, searches, agents or commands now collapse into a single tidy view in the chat.",
      "Long conversations stay fast — old tool output is trimmed automatically before a full compaction is needed.",
      "Destructive commands (rm -rf, disk format, git reset --hard…) now always ask for confirmation before running.",
      "Search: filter files by name in the files panel.",
      "Skip an agent question instead of having to answer it.",
    ],
  },
  {
    version: "0.2.7",
    date: "June 2, 2026",
    added: [
      "Voice input: hold the mic button to talk and have your words transcribed straight into the chat.",
      "Effort selector: choose how hard the model thinks before answering, from Low to Max.",
    ],
    fixed: [
      "Scrolling up while the model is writing no longer yanks you back to the bottom.",
      "The \"Apply plan\" banner now appears only after a real plan has been written, not on any reply in plan mode.",
    ],
  },
  {
    version: "0.2.6",
    date: "June 2, 2026",
    improved: [
      "Maintenance re-release of the signed Windows build for a smoother auto-update.",
    ],
  },
  {
    version: "0.2.5",
    date: "June 2, 2026",
    added: [
      "Overclock tachometer: a live gauge that shows the model's output speed.",
    ],
    improved: [
      "The Windows installer is now code-signed, so it no longer triggers an \"unknown publisher\" warning.",
    ],
  },
  {
    version: "0.2.4",
    date: "June 1, 2026",
    added: [
      "Send feedback right from the app — report a bug, request a feature, or ask about billing, with an optional screenshot.",
      "Automatic chat titles: conversations now get a short, descriptive name.",
      "Account page: see your active sessions, sign out on all devices, and delete your account.",
      "Filter and sort connectors by type, category, and popularity.",
    ],
  },
  {
    version: "0.2.2",
    date: "May 31, 2026",
    added: [
      "Plugins panel — browse and install plugins from marketplaces.",
      "Skills directory — discover and install skills from the skills.sh ecosystem.",
      "Usage dashboard — see token spend by model with an activity heatmap.",
      "Customize hub in the sidebar to manage skills, connectors, and plugins in one place.",
      "Multi-language support — the app now speaks 10 languages.",
      "Light / dark / system theme switcher.",
      "Per-project sessions with chat history and rewind to an earlier snapshot.",
    ],
    improved: [
      "Connectors now show logos, categories, and trending info; Google Workspace sign-in via OAuth.",
    ],
  },
  {
    version: "0.2.1",
    date: "May 30, 2026",
    added: [
      "Changelog viewer — see what's new from the account menu.",
    ],
    fixed: [
      "Starting a dev server no longer opens a separate terminal window; its output stays in the in-app Terminal.",
    ],
  },
  {
    version: "0.2.0",
    date: "May 30, 2026",
    added: [
      "Automatic updates: Nyxs checks for new versions and shows an alert in the sidebar to install them.",
      "Attach an element from the live preview to your message as a compact chip — click it, then describe the change you want.",
      "One-click dev server: Nyxs remembers how to start your project and relaunches it from the preview pane.",
    ],
    fixed: [
      "The live preview no longer gets stuck on the loading screen when a dev server uses hot reload.",
    ],
  },
];
