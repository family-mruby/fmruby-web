# For the test only (test/rack/run.rb on CRuby): a WEBrick program that names
# its port itself (the documentation's examples say 8000) listens on
# FMRB_TEST_PORT instead, so the test does not need that port free. The
# program's text is not touched.
require "webrick"

module FmrbTestPort
  def initialize(config = {}, default = WEBrick::Config::HTTP)
    super(config.merge(Port: Integer(ENV.fetch("FMRB_TEST_PORT"))), default)
  end
end
WEBrick::HTTPServer.prepend(FmrbTestPort)
