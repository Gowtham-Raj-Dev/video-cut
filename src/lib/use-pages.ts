import type { FaqItem } from "@/lib/content";

/** One page per real video-cutting job. Steps use the exact button names in /cutter/. */
export type UsePageData = {
  slug: string;
  /** Short label for links. */
  label: string;
  /** ≤60 characters, search phrase first. */
  title: string;
  /** ≤160 characters. */
  description: string;
  h1: string;
  intro: string;
  steps: string[];
  sections: { h2: string; p: string[] }[];
  faqs: FaqItem[];
  related: string[];
};

export const USE_PAGES: UsePageData[] = [
  {
    slug: "trim-video-online",
    label: "Trim a video",
    title: "Trim Video Online Free – No Watermark | CodeLove",
    description: "Trim a video online free: cut the start, the end or a part in the middle, then save as MP4. No upload, no watermark, no sign-up. MP4, MOV, MKV.",
    h1: "Trim a video online, free and without a watermark",
    intro: "Cut off the shaky start, the long goodbye, or a mistake in the middle. The video opens in your browser and stays on your device.",
    steps: [
      "Open Video Cut and drop your video in.",
      "Choose “Reframe Only” so the whole video comes in as one piece, and press the generate button.",
      "Open the clip's three-dot menu and pick “Edit this Short”. In the Frame tool, choose Original to keep the video's own shape.",
      "Drag the edges on the timeline, or move the playhead and press I for the new start and O for the new end.",
      "Export and download the MP4.",
    ],
    sections: [
      {
        h2: "Cutting a piece out of the middle",
        p: ["Put the playhead where the bad part begins and press S to split. Move to where it ends and press S again. Select the piece between the two cuts and press Delete. Export the rest as one video. Ctrl + Z brings back anything you remove by mistake."],
      },
      {
        h2: "Will trimming lower the quality?",
        p: ["If a trim is your only change and the frame is Original, the video is copied without re-encoding, which is fast and keeps the quality. A copied cut starts at the nearest key frame, so it can begin slightly earlier than the point you picked. If you change the frame, colour, text or speed, the video is encoded again."],
      },
    ],
    faqs: [
      { q: "Can I trim a video on my phone?", a: "Yes, it opens in a phone browser. Long or 4K files need a lot of memory, so use a computer for those." },
      { q: "Is my video uploaded?", a: "No. Trimming happens inside your browser, on your own device." },
      { q: "Can I trim a YouTube video by its link?", a: "No. You need the video file itself, such as your own original recording." },
    ],
    related: ["split-video-into-parts", "change-video-speed", "mkv-cutter"],
  },
  {
    slug: "split-video-into-parts",
    label: "Split a video into parts",
    title: "Split Video into Parts Online Free | CodeLove Video Cut",
    description: "Split a long video into equal parts or fixed lengths such as 30 or 60 seconds. Free, in your browser, no watermark, all parts in one ZIP.",
    h1: "Split a video into parts, equal or by length",
    intro: "Turn one long file into neat numbered parts. Choose how many parts you want or how long each should be, and download them together.",
    steps: [
      "Open Video Cut and drop your video in.",
      "Choose “Cut into Shorts”, then “Full Video (0s miss)” so no second is left out.",
      "Pick a cut length (30, 45, 60 seconds or your own, from 10 to 180) or choose 2 to 5 equal parts.",
      "Generate, check the parts, and press Download ZIP.",
    ],
    sections: [
      {
        h2: "Need more than five parts?",
        p: ["Open any clip's three-dot menu, choose “Edit this Short”, and go to the Clips tool. There you can split into 2 to 20 equal parts, set the seconds per part, or split by hand at the exact moment you want."],
      },
      {
        h2: "What happens to the leftover seconds",
        p: ["A 5 minute 10 second video cut into 30-second parts leaves 10 seconds over. You can spread them across all the parts, so each one runs slightly longer, or keep them as a short last part. The panel shows both results before you generate."],
      },
      {
        h2: "Splitting is not compressing",
        p: ["Parts are smaller because they are shorter. If one part is still too big to send, use more parts, or shrink the file with our free Video Compressor."],
      },
    ],
    faqs: [
      { q: "Can I split a one-hour video?", a: "Yes. We set no length limit, but your device does the work, so a computer with free memory is best for long files." },
      { q: "Are the parts numbered?", a: "Yes. They are numbered in order, so they are easy to upload one after another." },
      { q: "Can I add “Part 1”, “Part 2” on the video?", a: "Yes. In the editor's Text tool, write {n} in the text and it becomes the part number on every clip." },
    ],
    related: ["whatsapp-status-video-splitter", "trim-video-online", "cut-long-video-into-shorts"],
  },
  {
    slug: "cut-long-video-into-shorts",
    label: "Long video into Shorts",
    title: "Cut Long Video into Shorts Free with AI | CodeLove",
    description: "Cut a long YouTube video, podcast or class into vertical Shorts free. AI picks moments, adds captions and frames the speaker. No watermark.",
    h1: "Cut a long video into Shorts",
    intro: "You already have the long video. Video Cut suggests moments from it that can stand alone, makes them vertical and puts captions on top.",
    steps: [
      "Open Video Cut and drop in your long video file.",
      "Choose “Cut + Auto Frame” to follow the speaker, or “Cut into Shorts” for a fixed frame.",
      "Keep “Auto Viral Cuts” and set the clip length.",
      "Choose the spoken language and a caption style, then generate.",
      "Watch every clip, fix what needs fixing, then download it or send it to UTubeFlow.",
    ],
    sections: [
      {
        h2: "Treat the AI picks as a shortlist",
        p: ["The score is a guess based on what is said and how it sounds. It can't promise views. Keep the clips that make sense without the rest of the video, begin on a strong sentence and end when the point is made. Two good Shorts beat ten weak ones."],
      },
      {
        h2: "Videos that work well",
        p: ["Podcasts, interviews, lessons, talks and reaction videos give the best results because the speech tells the tool where ideas start and stop. Music videos, silent gameplay and scenery have few words to work with, so cut those by length or by hand."],
      },
      {
        h2: "Use videos you have the rights to",
        p: ["Cut your own uploads or videos you have permission to use. Cutting someone else's video into a Short does not make it yours, and reused content can cost a channel its monetization."],
      },
    ],
    faqs: [
      { q: "Can I paste a YouTube link?", a: "No. Upload the file. For your own channel, you can download your uploads from YouTube Studio." },
      { q: "How long can a YouTube Short be?", a: "YouTube accepts vertical and square videos of up to 3 minutes as Shorts. Many creators stay under 60 seconds because short clips are easier to watch to the end." },
      { q: "Which languages are detected?", a: "Tamil, English, Hindi, Kannada and Telugu are on the main list, and you can choose more languages from the menu." },
    ],
    related: ["horizontal-to-vertical-video", "add-captions-to-video", "split-video-into-parts"],
  },
  {
    slug: "horizontal-to-vertical-video",
    label: "Horizontal to vertical (9:16)",
    title: "Horizontal to Vertical Video Converter Free 9:16 | CodeLove",
    description: "Convert a horizontal 16:9 video to vertical 9:16 for Shorts, Reels and TikTok. Blur background, crop or bars. Free, no watermark, no upload.",
    h1: "Convert horizontal video to vertical 9:16",
    intro: "Make a landscape video fill a phone screen. Crop in on the person, or keep the full picture with a soft blurred background.",
    steps: [
      "Open Video Cut and drop your landscape video in.",
      "Choose “Reframe Only” to convert the whole video without cutting it.",
      "Click the preview to change the frame between fill, blur, black and colour.",
      "Generate and download the MP4.",
    ],
    sections: [
      {
        h2: "Crop, blur or bars?",
        p: [
          "Crop fills the whole screen but keeps only about a third of a 16:9 picture's width. It suits one person talking. Blur keeps everything visible, which is right for slides, games and group shots, though the picture itself is smaller. Plain bars do the same with a solid colour.",
          "If a crop cuts someone off, open the editor's Frame tool and move the picture left or right, or zoom.",
        ],
      },
      {
        h2: "When the speaker moves",
        p: ["A fixed crop loses a person who walks around. Pick “Cut + Auto Frame” instead, and the frame follows the speaker. With two people sitting far apart, blur is usually the safer choice."],
      },
      {
        h2: "Other shapes",
        p: ["The editor also has 1:1 for square posts, 4:5 for the Instagram feed and 16:9 for normal YouTube videos."],
      },
    ],
    faqs: [
      { q: "What size is a vertical video?", a: "9:16 at Full HD is 1080 × 1920 pixels. In the editor you can export at 1080p, 720p or 480p." },
      { q: "Can I turn a vertical video into horizontal?", a: "Yes. Open it in the editor and choose 16:9 in the Frame tool. Blur fill covers the empty sides." },
      { q: "Will it lose quality?", a: "Changing the shape needs a new encode, and cropping enlarges part of the picture, so start with the best original you have." },
    ],
    related: ["cut-long-video-into-shorts", "add-captions-to-video", "trim-video-online"],
  },
  {
    slug: "whatsapp-status-video-splitter",
    label: "WhatsApp status splitter",
    title: "WhatsApp Status Video Splitter Free | CodeLove Video Cut",
    description: "Split a long video into 30 or 60 second parts for WhatsApp Status. Free, numbered in order, no watermark, and nothing is uploaded.",
    h1: "Split a long video for WhatsApp Status",
    intro: "WhatsApp cuts off a status video that is too long. Split it first and post the parts in order, so your friends see all of it.",
    steps: [
      "Open Video Cut and drop your video in.",
      "Choose “Cut into Shorts”, then “Full Video (0s miss)”.",
      "Pick 30s or 60s, or type your own length under Custom.",
      "Generate, then download the parts one by one or as a ZIP.",
      "Add them to your status in number order.",
    ],
    sections: [
      {
        h2: "30 seconds or longer?",
        p: ["The status limit was 30 seconds for years, and WhatsApp has raised it over time. What you get depends on your app version. Thirty-second parts are the safe choice; if your app accepts longer ones, 60 seconds means fewer parts to post."],
      },
      {
        h2: "Keep it sharp",
        p: ["WhatsApp compresses every status, so small text goes blurry. Vertical video fills the screen and looks clearer than a small landscape strip. On a phone, unzip the file first or download the parts one at a time, so they show up in your gallery."],
      },
    ],
    faqs: [
      { q: "Do I need to install an app?", a: "No. It runs in the browser on a phone or computer." },
      { q: "Will the parts have a watermark?", a: "No. Video Cut never adds one." },
      { q: "Will a second be missing between two parts?", a: "“Full Video (0s miss)” makes each part start where the one before it ended." },
    ],
    related: ["split-video-into-parts", "horizontal-to-vertical-video", "trim-video-online"],
  },
  {
    slug: "add-captions-to-video",
    label: "Add captions to a video",
    title: "Add Captions to Video Free – Auto Subtitles | CodeLove",
    description: "Add captions to a video automatically, free. Animated word-by-word subtitles in English, Tamil, Hindi, Telugu and Kannada. No watermark.",
    h1: "Add captions to a video automatically",
    intro: "Many people watch with the sound off. Video Cut listens to the speech, writes the words and burns them into the picture in the style you choose.",
    steps: [
      "Open Video Cut and drop your video in.",
      "Choose “Captions Only” to keep the full length, with its original size or 9:16.",
      "Pick the voice language, the voice engine and a caption style.",
      "Generate, then read the captions and correct any wrong words.",
      "Download the finished MP4.",
    ],
    sections: [
      {
        h2: "Choosing a voice engine",
        p: ["The browser engines download a speech model once, from about 40 MB to 740 MB, and then work on your device. Bigger models hear better and run slower. The cloud engines (Gemini, Groq, OpenAI) are quicker and stronger with songs and Indian languages, but they need your own API key and the sound is sent to that company."],
      },
      {
        h2: "Captions people can read",
        p: ["Use few words per line, a thick font and strong contrast. Keep text away from the very bottom, where Shorts and Reels place their buttons and titles. Always check names and numbers, because that's where speech tools slip."],
      },
    ],
    faqs: [
      { q: "Does it support Tamil captions?", a: "Yes, in Tamil script with proper Tamil fonts. Hindi, Telugu and Kannada have their own fonts too." },
      { q: "Burned-in captions or an SRT file?", a: "Burned-in captions are part of the picture and show everywhere. An SRT file can be switched on and off on YouTube. If you only need the SRT, our Audio to Text site makes one." },
      { q: "Is my video uploaded for captions?", a: "Not with the browser engines. With a cloud engine, only that engine's provider receives the sound, using your key." },
    ],
    related: ["cut-long-video-into-shorts", "horizontal-to-vertical-video", "change-video-speed"],
  },
  {
    slug: "mkv-cutter",
    label: "MKV cutter",
    title: "MKV Cutter Online Free – Keep One Audio Track | CodeLove",
    description: "Cut MKV files online free and keep the audio language you want. Split or trim MKV with several audio tracks in your browser, with no upload.",
    h1: "MKV cutter with audio track selection",
    intro: "MKV files often hold several languages in one file, and most online cutters keep the wrong one. Video Cut lists the tracks and lets you choose.",
    steps: [
      "Open Video Cut and drop your MKV file in.",
      "If it has more than one audio track, choose the language you want.",
      "Pick how to cut: by length, into equal parts, or by hand in the editor.",
      "Generate and download the clips.",
    ],
    sections: [
      {
        h2: "If the MKV won't open",
        p: ["MKV is only a container. What matters is the video inside it. H.264 plays in nearly every browser, while H.265 (HEVC) and 10-bit video depend on your browser and graphics chip. If you see a black picture, try Chrome or Edge on a newer computer, or convert the file to H.264 first."],
      },
      {
        h2: "Audio track names",
        p: ["The language shown comes from the file's own labels. Some files have none, or wrong ones, so listen to the preview before you export a long batch."],
      },
    ],
    faqs: [
      { q: "Can I cut an MKV without re-encoding?", a: "Yes. In the editor, keep the frame on Original and make no other change than the cut. The video is then copied as it is." },
      { q: "Can I keep two audio languages?", a: "No. Each export keeps one audio track." },
      { q: "How large can the file be?", a: "We set no limit. Your browser's memory is the real limit, so close other tabs for files of several gigabytes." },
    ],
    related: ["trim-video-online", "split-video-into-parts", "change-video-speed"],
  },
  {
    slug: "change-video-speed",
    label: "Change video speed",
    title: "Change Video Speed Online – Slow or Fast | CodeLove",
    description: "Speed up or slow down a video online free, from 0.25× to 4×, with the sound kept in step. No watermark, no upload. Save as MP4.",
    h1: "Speed up or slow down a video online",
    intro: "Make a long process quick or a quick moment slow. Choose from 0.25× to 4× and see the result before you save.",
    steps: [
      "Open Video Cut and drop your video in.",
      "Choose “Reframe Only” and generate, so the full video stays in one piece.",
      "Open the clip's three-dot menu, pick “Edit this Short” and set the Frame tool to Original.",
      "Open the Speed tool, choose a speed and play it back.",
      "Export and download the MP4.",
    ],
    sections: [
      {
        h2: "Which speed to use",
        p: ["For talking videos, 1.25× tightens a slow speaker and still sounds natural. Cooking, drawing and cleaning clips look good at 2× to 4×. At 4×, one minute becomes 15 seconds."],
      },
      {
        h2: "Smooth slow motion needs more frames",
        p: ["A normal 30 fps video at 0.5× shows only 15 new pictures a second, so it can look choppy. Film at 60 or 120 fps when you plan to slow it down. If the voice sounds odd, mute it in the Audio tool and add music."],
      },
    ],
    faqs: [
      { q: "Does the sound change too?", a: "Yes. The sound follows the new speed and keeps its pitch, so voices don't turn squeaky." },
      { q: "Can I speed up only one part?", a: "The speed applies to the whole export. Export that part on its own at the new speed, then join the pieces in a video editor." },
      { q: "Is there a watermark?", a: "No, and you don't need an account." },
    ],
    related: ["trim-video-online", "cut-long-video-into-shorts", "add-captions-to-video"],
  },
];

export function getUsePage(slug: string): UsePageData {
  const page = USE_PAGES.find((p) => p.slug === slug);
  if (!page) throw new Error(`Unknown use page ${slug}`);
  return page;
}
