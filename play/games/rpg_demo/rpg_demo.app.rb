# rpg_demo: a small top-down RPG.
#
# The engine is the app rd_engine (installed with this one, app_requires);
# this game is its story, maps and pictures, in scenario/ (game.json says
# what is where).
begin
  require "/app/usr/rd_engine/rd_engine"
rescue LoadError
  raise "Needs the RPG engine (rd_engine). Install it from App Store."
end

class RpgDemoApp < RdGameApp
end
