# rd_engine: RdSave, the one saved journey, a JSON file.
#
# RdGame decides what goes in; this only reads and writes it. A new save is
# written beside the old one and then put in its place, so a save cut short
# never spoils the last good one (dungeon_tale's way).
class RdSave
  def initialize(path)
    @path = path
  end

  def exist? = File.exist?(@path)

  # The saved Hash, or nil when there is none (or it cannot be read).
  def read
    return nil unless File.exist?(@path)
    data = RdJson.parse(File.read(@path))
    data.is_a?(Hash) ? data : nil
  rescue StandardError
    puts "rd_engine: save unreadable, starting anew"
    nil
  end

  def write(data)
    tmp = @path + ".tmp"
    File.open(tmp, "w") { |f| f.write(JSON.generate(data)) }
    File.delete(@path) if File.exist?(@path)
    File.rename(tmp, @path)
  end
end
