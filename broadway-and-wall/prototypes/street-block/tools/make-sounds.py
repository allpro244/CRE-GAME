#!/usr/bin/env python3
"""THE GAME'S SOUNDS, cut from their sources into godot/sound/ (committed: a source page can go away, a build must not).

    python3 tools/make-sounds.py <folder for the downloads> [name ...]

SOURCES says where each comes from, who made it and under what license, each read on the sound's own page (December 2026
and January 2027). Freesound's are the site's own high-quality previews: the originals need an account. What a name here
becomes is in BEDS (the city, each a loop without a seam), MUSIC and CUES (the short ones, most of them played on two
vibraphone recordings). Loudness is set by ffmpeg's loudnorm measure, so that no file is louder than its kind.
Writes godot/sound/sources.json, which test/sounds.mjs reads. Needs ffmpeg and numpy.
"""
import json, os, subprocess, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "godot", "sound")
SR = 44100
CC0, BY = "CC0 1.0", "CC BY 4.0"
FS = "https://cdn.freesound.org/previews/"
MUS = "https://incompetech.com/music/royalty-free/mp3-royaltyfree/"

# key: (title, maker, license, page, file)
SOURCES = {
    "rooftop": ("New York City night evening rooftop ambience", "SpliceSound", CC0, "https://freesound.org/people/SpliceSound/sounds/369891/", FS + "369/369891_1480854-hq.mp3"),
    "street": ("New York Street Ambience", "lazymonk", CC0, "https://freesound.org/people/lazymonk/sounds/214319/", FS + "214/214319_1175748-hq.mp3"),
    "site": ("construction site 14th st.1", "overmedium", CC0, "https://freesound.org/people/overmedium/sounds/660970/", FS + "660/660970_2396512-hq.mp3"),
    "birds": ("spring birds loop with low cut new jersey", "steaq", CC0, "https://freesound.org/people/steaq/sounds/548383/", FS + "548/548383_1474204-hq.mp3"),
    "water": ("Water lapping at shore on McClintock Bay", "SoundsLikeYukon", CC0, "https://freesound.org/people/SoundsLikeYukon/sounds/758708/", FS + "758/758708_1544275-hq.mp3"),
    "rain": ("Rain (strong), city, street, distant traffic", "Dominik_W", CC0, "https://freesound.org/people/Dominik_W/sounds/398593/", FS + "398/398593_4162229-hq.mp3"),
    "wind": ("Small winter storm in the city", "Garuda1982", CC0, "https://freesound.org/people/Garuda1982/sounds/720976/", FS + "720/720976_2061858-hq.mp3"),
    "pen": ("Signing a signature", "Froey_", CC0, "https://freesound.org/people/Froey_/sounds/818441/", FS + "818/818441_8331855-hq.mp3"),
    "stamp": ("traditional stamp", "I.fekry", CC0, "https://freesound.org/people/I.fekry/sounds/470710/", FS + "470/470710_9906084-hq.mp3"),
    "till": ("old cash register open and close with a bing", "clubmydia+", CC0, "https://freesound.org/people/clubmydia+/sounds/584168/", FS + "584/584168_11720717-hq.mp3"),
    "door": ("door metal big heavy close kinda slam thud echo", "kyles", CC0, "https://freesound.org/people/kyles/sounds/406197/", FS + "406/406197_612689-hq.mp3"),
    "claps": ("Small applause", "Breviceps", CC0, "https://freesound.org/people/Breviceps/sounds/462362/", FS + "462/462362_9159316-hq.mp3"),
    "vibes": ("vibnot06 (B4 on a vibraphone, hard stick)", "Komponist", CC0, "https://freesound.org/people/Komponist/sounds/33188/", FS + "33/33188_85641-hq.mp3"),
    "vibes_low": ("Vibraphone Scale", "ghostwiremedia", CC0, "https://freesound.org/people/ghostwiremedia/sounds/537875/", FS + "537/537875_11458175-hq.mp3"),
}
for key, title in {"cool_vibes": "Cool Vibes", "samba_isobel": "Samba Isobel", "poppers_and_prosecco": "Poppers and Prosecco", "smooth_lovin": "Smooth Lovin",
                   "backed_vibes": "Backed Vibes (clean)", "past_sadness": "Past Sadness", "i_knew_a_guy": "I Knew a Guy", "night_on_the_docks": "Night on the Docks - Piano"}.items():
    SOURCES[key] = (title, "Kevin MacLeod (incompetech.com)", BY, "https://incompetech.com/music/royalty-free/", MUS + title.replace(" ", "%20") + ".mp3")

# The city: (source, from, seconds, LUFS). Each stretch is the calmest one without a word spoken in it (silero-vad over the
# whole recording): CC0 covers the recording, not the voices of people who walk by.
BEDS = {
    "high": ("rooftop", 607, 80, -30), "street": ("street", 248, 70, -27), "site": ("site", 23, 45, -28), "birds": ("birds", 11, 80, -32),
    "water": ("water", 1, 36, -30), "rain": ("rain", 1, 52, -28), "wind": ("wind", 36, 70, -30),
}
SEAM = 3.0
MUSIC = ["cool_vibes", "samba_isobel", "poppers_and_prosecco", "smooth_lovin", "backed_vibes", "past_sadness", "i_knew_a_guy", "night_on_the_docks"]
MUSIC_LUFS = -23
B4, LOW = 71, {48: (0.21, 1.24), 50: (1.47, 2.33), 52: (2.55, 3.43), 53: (3.47, 4.54), 55: (4.58, 8.0)}   # (midi: where its note is)


def read(key):
    f = os.path.join(RAW, key + ".mp3")
    if not os.path.exists(f):
        subprocess.run(["curl", "-sfL", "-m", "300", "-A", "Mozilla/5.0", "-o", f, SOURCES[key][4]], check=True)
    b = subprocess.run(["ffmpeg", "-v", "error", "-i", f, "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(b, np.float32).reshape(-1, 2).astype(float)


def cut(a, t0, t1, fade_in=0.01, fade_out=0.1):
    x = a[int(t0 * SR):int(t1 * SR)].copy()
    i, o = (min(len(x), max(1, int(f * SR))) for f in (fade_in, fade_out))
    x[:i] *= np.linspace(0, 1, i)[:, None]
    x[-o:] *= (np.cos(np.linspace(0, np.pi, o)) * 0.5 + 0.5)[:, None]
    return x


def level(x, peak):
    return x * (10 ** (peak / 20) / max(1e-9, np.abs(x).max()))


def mix(parts):
    """[(seconds, sound, gain in dB)]"""
    n = max(int(t * SR) + len(x) for t, x, _ in parts)
    out = np.zeros((n, 2))
    for t, x, g in parts:
        s = int(t * SR)
        out[s:s + len(x)] += x * 10 ** (g / 20)
    return out


def note(midi, secs, low=False):
    """One vibraphone note: the recorded one nearest to it, played faster or slower."""
    if low:
        base = min(LOW, key=lambda m: abs(m - midi))
        a = cut(read("vibes_low"), *LOW[base], 0.003, 0.05)
    else:
        base, a = B4, cut(read("vibes"), 0.0, 7.0, 0.001, 0.5)
        a = a[int(np.argmax(np.abs(a).max(1) > 0.02)):]
    r = 2 ** ((midi - base) / 12)
    at = np.arange(0, len(a) - 1, r)
    x = np.stack([np.interp(at, np.arange(len(a)), a[:, c]) for c in (0, 1)], 1)
    return level(cut(x, 0, min(secs, len(x) / SR), 0.002, min(secs * 0.6, 1.2)), -6)


def cues():
    pen, stamp, till = read("pen"), read("stamp"), read("till")
    signed = mix([(0, level(cut(pen, 1.95, 2.62, 0.05, 0.08), -12), 0), (0.66, level(cut(stamp, 0.50, 1.15, 0.002, 0.3), -6), 0)])
    opened = mix([(0, note(55, 2.6, True), 0), (0.01, note(67, 2.0), -8), (0.24, note(60, 2.8), -2), (0.25, note(72, 2.0), -9)])
    return {
        # a lease, a loan, a building bought: the pen, then the stamp
        "signed": (signed, -25),
        "left": (mix([(0, note(64, 1.4), 0), (0.2, note(60, 1.8), -1)]), -29),
        "needs": (mix([(0, note(67, 1.2), 0), (0.16, note(72, 1.8), 0)]), -27),
        "sale": (cut(till, 2.15, 4.25, 0.005, 0.5), -25),
        "loss": (cut(till, 10.2, 11.4, 0.01, 0.3), -27),
        "opened": (opened, -23),
        "front": (mix([(0, level(opened, -6), 0), (0.5, level(cut(read("claps"), 0.05, 4.4, 0.3, 1.6), -16), 0)]), -22),
        "milestone": (mix([(i * 0.11, note(m, 2.2), -i) for i, m in enumerate([60, 64, 67, 72])]), -24),
        "year": (mix([(i * 0.03, note(m, 2.6), 0) for i, m in enumerate([60, 64, 67])]), -29),
        "taken": (mix([(0, level(cut(read("door"), 0.28, 2.9, 0.002, 1.2), -6), 0), (0.5, note(50, 0.9, True), -8)]), -23),
        "shock": (mix([(0, note(48, 1.0, True), 0), (0.02, note(54, 3.0, True), 0), (0.04, note(57, 3.2, True), -2)]), -23),
        "over": (mix([(0, note(55, 1.6, True), 0), (0.9, note(52, 0.9, True), 0), (1.8, note(57 - 12, 1.3, True), 0), (1.84, note(57, 3.4, True), -6)]), -24),
        "error": (level(cut(note(53, 0.5, True), 0, 0.22, 0.004, 0.16), -14), None),
    }


def loud(f):
    t = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", f, "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr.rsplit("Summary", 1)[-1]
    get = lambda k: float(next(l for l in t.split("\n") if l.strip().startswith(k)).split()[1])
    return get("I:"), get("Peak:")


def write(name, x, lufs, q):
    wav = os.path.join(RAW, name + ".wav")
    put = lambda y: subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-c:a", "pcm_f32le", wav], input=y.astype(np.float32).tobytes(), check=True)
    if lufs is not None:
        # (a sound shorter than the meter's 0.4 s window cannot be measured alone: three seconds of silence follow it)
        put(np.concatenate([x, np.zeros((SR * 3, 2))]) if len(x) < SR * 4 else x)
        x = x * 10 ** ((lufs - loud(wav)[0]) / 20)
    top = np.abs(x).max()
    if top > 0.84: x = x * 0.84 / top     # (-1.5 dB: nothing clips)
    put(x)
    f = os.path.join(OUT, name + ".ogg")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", wav, "-map_metadata", "-1", "-c:a", "libvorbis", "-q:a", str(q), f], check=True)
    print("%-22s %6.1f s  %5.0f KB  %.1f LUFS, peak %.1f" % (name, len(x) / SR, os.path.getsize(f) / 1024, *loud(f)), flush=True)


def main():
    global RAW
    RAW, only = sys.argv[1], sys.argv[2:]
    os.makedirs(RAW, exist_ok=True); os.makedirs(OUT, exist_ok=True)
    want = lambda n: not only or n in only
    for name, (src, t, secs, lufs) in BEDS.items():
        if not want(name): continue
        a = read(src); s, n, k = int(t * SR), int(secs * SR), int(SEAM * SR)
        x = a[s:s + n].copy(); n = len(x) - k
        # the end runs into the beginning: its last seconds are laid over the first ones
        w = np.linspace(0, np.pi / 2, k)[:, None]
        loop = x[:n].copy(); loop[:k] = x[:k] * np.sin(w) + x[n:n + k] * np.cos(w)
        write(name, loop, lufs, 1)
    for name in MUSIC:
        if want(name): write(name, read(name), MUSIC_LUFS, 2)
    for name, (x, lufs) in cues().items() if any(want(n) for n in ["signed", "left", "needs", "sale", "loss", "opened", "front", "milestone", "year", "taken", "shock", "over", "error"]) else ():
        if want(name): write(name, x, lufs, 3)
    json.dump([{"title": t, "by": by, "license": lic, "page": page} for t, by, lic, page, _ in SOURCES.values()], open(os.path.join(OUT, "sources.json"), "w"), indent=1)


main()
