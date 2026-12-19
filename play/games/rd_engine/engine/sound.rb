# rd_engine: RdSound, the music and the sound effects.
#
# A tune is an FMSQ file (scenario/sounds/<name>.fmsq, made from
# scenario/src/music/*.mml by tools/make_music.rb), played by the audio task
# on the MAIN APU: a looping one goes on by itself, a short one (a jingle)
# plays once and the scene after it starts its own tune. All of them share
# one FMSQ slot, loaded again at each play (another app may have used it).
# The effects are notes on the SUB APU (note_on_raw allocates nothing), their
# later steps run by tick from the app's update. One effect at a time.
#
# Typed text ticks: a short square-wave blip as a character of a message
# appears (blip, from RdWindow), in one of the VOICES -- the game's
# (game.json "voice") or a person's (person ... voice:). At most one every
# BLIP_GAP ms, so fast text (a battle's) sounds every few characters; never
# over an effect that is still sounding (the blip waits, the effect goes on).
#
# Without sound (no FmrbAudio, a file missing, the player turned it off)
# everything here does nothing and the game plays on. Copied from Nova
# Front's NfSound and changed.
class RdSound
  SLOT = 9          # machine-wide; Nova Front uses 4-8, others 0 and 12-14
  P1 = 0            # FmrbAudio::CH_PULSE1
  P2 = 1
  NZ = 3            # the noise; its "freq" is a period index 0-15

  # name => steps [ms from the start, channel, freq (-1: off), volume 0-15,
  # duty 0-3], in time order.
  SE = {
    move: [[0, P1, 1568, 2, 2], [18, P1, -1, 0, 0]],
    ok: [[0, P1, 988, 5, 2], [40, P1, 1319, 5, 2], [80, P1, -1, 0, 0]],
    back: [[0, P1, 659, 4, 2], [40, P1, 440, 4, 2], [80, P1, -1, 0, 0]],
    hit: [[0, NZ, 5, 11, 0], [40, NZ, 8, 8, 0], [90, NZ, -1, 0, 0]],
    hurt: [[0, NZ, 10, 12, 0], [0, P2, 220, 7, 0], [60, P2, 147, 6, 0], [120, P2, -1, 0, 0],
           [160, NZ, -1, 0, 0]],
    spell: [[0, P1, 523, 5, 1], [40, P1, 784, 5, 1], [80, P1, 1047, 5, 1], [120, P1, 1568, 4, 1],
            [160, P1, 2093, 3, 1], [220, P1, -1, 0, 0]],
    heal: [[0, P1, 784, 4, 2], [70, P1, 988, 4, 2], [140, P1, 1175, 4, 2], [210, P1, 1568, 3, 2],
           [300, P1, -1, 0, 0]],
    run: [[0, P1, 1047, 5, 2], [40, P1, 784, 5, 2], [80, P1, 523, 5, 2], [120, P1, 392, 4, 2],
          [170, P1, -1, 0, 0]],
    door: [[0, NZ, 12, 8, 0], [60, NZ, 14, 5, 0], [120, NZ, -1, 0, 0]],
    chest: [[0, P1, 659, 6, 2], [80, P1, 784, 6, 2], [160, P1, 1047, 6, 2], [280, P1, -1, 0, 0]],
    fall: [[0, P2, 392, 6, 1], [100, P2, 311, 6, 1], [200, P2, 262, 6, 1], [320, P2, -1, 0, 0]]
  }

  # The voices of typed text: [channel, freq, volume 0-15, duty 0-3]. Plain
  # blips of this engine's own choosing; none is "none" (silent).
  VOICES = {
    high: [P2, 1100, 5, 1],
    low: [P2, 370, 7, 1],
    soft: [P2, 740, 4, 2]
  }
  BLIP_MS = 20      # a blip is cut at the first tick after this (about a
                    # frame, 34 ms, as ticks come once a frame)
  BLIP_GAP = 60     # ms from one blip to the next, at least

  # How long each short tune lasts (ms), so a scene can wait it out.
  LENGTH = { win: 3200, level: 2250, inn: 3650 }

  attr_reader :on

  # app: the FmrbApp; gfx: its canvas (it copies files for the audio side);
  # dir: the scenario's directory; on: play or not.
  def initialize(app, gfx, dir, on)
    @gfx = gfx
    @dir = dir
    # Where the tunes are copied for the audio side: the game's own place
    # (/cache/app/rpg_demo/ for rpg_demo), so two games' tunes never mix.
    @cache = "/cache/app/" + app.app_handle_name + "/"
    @on = on
    @tune = nil       # the tune asked for last, played or not
    @synced = {}      # tunes already copied to @cache
    @queue = []       # the effect's pending steps: [at, channel, freq, volume, duty]
    @blip_at = -BLIP_GAP
    @audio = nil
    begin
      @audio = FmrbAudio.new(app)
    rescue => e
      puts "rd_engine: no sound (#{e.message})"
    end
  end

  def on=(v)
    @on = v
    if v
      play(@tune)
    else
      quiet
    end
  end

  # The scene's tune; the one already playing goes on. nil: silence.
  def bgm(name)
    return if name == @tune
    @tune = name
    if name
      play(name)
    else
      quiet
    end
  end

  # A short tune, once. The scene's tune starts again with the next bgm.
  def jingle(name)
    @tune = nil
    play(name)
  end

  def se(name)
    return unless @audio && @on
    silence_effects
    now = Machine.board_millis
    steps = SE[name]
    i = 0
    while i < steps.size
      s = steps[i]
      @queue << [now + s[0], s[1], s[2], s[3], s[4]]
      i += 1
    end
    tick(now)
  end

  # A character of a message appeared: a blip in voice (a VOICES name, or
  # nil / :none for none), unless one sounded less than BLIP_GAP ago or an
  # effect is still sounding.
  def blip(now, voice)
    v = VOICES[voice]
    return unless v && @audio && @on
    tick(now)
    return unless @queue.empty?
    return if now - @blip_at < BLIP_GAP
    @blip_at = now
    @audio.note_on_raw(v[0], v[1], v[2], v[3], 0)
    @queue << [now + BLIP_MS, v[0], -1, 0, 0]
  end

  # A voice's name as game.json or an event writes it ("high", :low, "none",
  # nil): its Symbol, or nil for none. Raises for a name that is no voice.
  def self.voice(name)
    return nil if name.nil? || name.to_s == "none"
    v = name.to_sym
    raise ArgumentError, "rd_engine: no voice #{name}" unless VOICES.key?(v)
    v
  end

  # Runs the effect's steps that are due. From the app's update, every frame.
  def tick(now)
    while !@queue.empty? && @queue[0][0] <= now
      s = @queue.shift
      if s[2] < 0
        @audio.note_off(s[1])
      else
        @audio.note_on_raw(s[1], s[2], s[3], s[4], 0)
      end
    end
  end

  def quiet
    return unless @audio
    silence_effects
    @audio.stop
  rescue => e
    puts "rd_engine: stop: #{e.message}"
  end

  private

  def play(name)
    return unless @audio && @on && name
    dest = @cache + name.to_s + ".fmsq"
    unless @synced[name]
      @gfx.sync_file(@dir + "sounds/" + name.to_s + ".fmsq", dest: dest)
      @synced[name] = true
    end
    @audio.load_fmsq_file(SLOT, dest)
    @audio.play_slot_raw(SLOT, FmrbAudio::MAIN)
  rescue => e
    puts "rd_engine: tune #{name}: #{e.message}"
  end

  def silence_effects
    @queue.clear
    ch = 0
    while ch < 4
      @audio.note_off(ch)
      ch += 1
    end
  end
end
