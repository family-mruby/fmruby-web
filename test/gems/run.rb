# A small test runner that works the same on CRuby and on the mruby VM.
#   ruby test/gems/run.rb FILE...           (CRuby)
#   build/host/bin/picoruby test/gems/run.rb FILE...
module GemTest
  @tests = []
  @fails = []
  @count = 0
  class << self
    attr_reader :tests, :fails
    attr_accessor :count, :current
  end

  class Failure < StandardError; end

  def self.engine = (RUBY_ENGINE == "ruby" ? "CRuby" : "mruby")
  def self.cruby? = RUBY_ENGINE == "ruby"
end

def test(name, &block)
  GemTest.tests << [name, block]
end

def assert(cond, msg = "assertion failed")
  GemTest.count += 1
  raise GemTest::Failure, msg unless cond
end

def assert_equal(exp, act, msg = nil)
  GemTest.count += 1
  return if exp == act
  raise GemTest::Failure, "#{msg + ': ' if msg}expected #{exp.inspect[0, 200]}, got #{act.inspect[0, 200]}"
end

def assert_raise(klass)
  GemTest.count += 1
  begin
    yield
  rescue klass
    return
  rescue Exception => e
    raise GemTest::Failure, "expected #{klass}, got #{e.class}: #{e.message}"
  end
  raise GemTest::Failure, "expected #{klass}, nothing raised"
end

TEST_DIR = File.expand_path(File.dirname(ARGV.empty? ? "." : ARGV[0]))
ARGV.dup.each { |f| load File.expand_path(f) }

GemTest.tests.each do |name, block|
  begin
    block.call
  rescue Exception => e
    GemTest.fails << "#{name}: #{e.class}: #{e.message}"
  end
end

GemTest.fails.each { |f| puts "FAIL #{f}" }
puts "#{GemTest.engine}: #{GemTest.tests.size} tests, #{GemTest.count} assertions, #{GemTest.fails.size} failures"
exit(GemTest.fails.empty? ? 0 : 1)
