# RbConfig in the browser: the only ruby is this VM, and Open3 runs a
# program given as RbConfig.ruby here (lib/open3.rb).
module RbConfig
  def self.ruby = "ruby"
end
