# RPG Engine (rd_engine), opened by itself: a small window that says what it
# is and which installed games use it. The engine is rd_engine.rb and
# engine/, which a game reads (doc/contract.md); this window loads none of
# it.
class RdEngineApp < FmrbApp
  APPS_DIR = "/app/usr"
  ROW_H = 14

  def on_create
    @gfx.set_font(:ja, 12)
    @ja = FmrbApp.language == "ja"
    @games = find_games
    draw_screen
  end

  # Nothing moves; a short wait keeps the app quick to close.
  def on_update
    100
  end

  private

  # The installed apps whose manifest names rd_engine (the games on it).
  def find_games
    found = []
    names = ::Dir.exist?(APPS_DIR) ? ::Dir.children(APPS_DIR).sort : []
    i = 0
    while i < names.size
      id = names[i]
      toml = APPS_DIR + "/" + id + "/" + id + ".app.toml"
      if id != "rd_engine" && ::File.exist?(toml) && ::File.read(toml).include?("\"rd_engine\"")
        found << id
      end
      i += 1
    end
    found
  rescue
    found
  end

  def draw_screen
    clear_user_area
    if @ja
      lines = ["RPG のエンジン", "RPG のゲームが使う部品です。", "遊ぶときはゲームを開きます。"]
      head = "使っているゲーム:"
      none = "(まだありません)"
    else
      lines = ["RPG Engine", "The part the RPG games run on.", "Open a game to play."]
      head = "Games that use it:"
      none = "(none yet)"
    end
    y = 4
    i = 0
    while i < lines.size
      @gfx.draw_text(6, y, lines[i], i == 0 ? theme_accent : theme_fg)
      y += ROW_H
      i += 1
    end
    y += 4
    @gfx.draw_text(6, y, head, theme_fg)
    y += ROW_H
    if @games.empty?
      @gfx.draw_text(14, y, none, theme_border)
    else
      i = 0
      while i < @games.size && y < @user_area_height - ROW_H
        @gfx.draw_text(14, y, @games[i], theme_fg)
        y += ROW_H
        i += 1
      end
    end
    @gfx.present
  end
end
