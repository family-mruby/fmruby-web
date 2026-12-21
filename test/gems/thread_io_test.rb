# picoruby-fmrb-thread-io (fmruby-core's lib/gems, which picoruby-cruby-compat
# depends on): the threads' names in their one-thread forms and
# Process.clock_gettime, the same answers as CRuby's own classes.
require "thread"
require "monitor"

test "require of the thread features is true or false, never an error" do
  %w[thread monitor io/nonblock io/wait].each do |f|
    r = require(f)
    assert r == true || r == false, f
  end
end

test "Process.clock_gettime" do
  a = Process.clock_gettime(Process::CLOCK_MONOTONIC)
  b = Process.clock_gettime(Process::CLOCK_MONOTONIC)
  assert a.is_a?(Float)
  assert b >= a
  assert Process.clock_gettime(Process::CLOCK_MONOTONIC, :millisecond).is_a?(Integer)
  assert (Process.clock_gettime(Process::CLOCK_REALTIME) - Time.now.to_f).abs < 2
end

test "Mutex and ConditionVariable on one thread" do
  m = Mutex.new
  assert_equal 3, m.synchronize { 1 + 2 }
  cv = ConditionVariable.new
  cv.signal
  cv.broadcast
  assert !m.locked?
end

test "Thread.current and its variables, Thread::Mutex" do
  t = Thread.current
  assert t.equal?(Thread.current)
  t[:fmrb_k] = 1
  assert_equal 1, Thread.current[:fmrb_k]
  assert_equal 1, Thread.current["fmrb_k"]
  assert Thread.current.key?(:fmrb_k)
  t[:fmrb_k] = nil
  t.thread_variable_set(:fmrb_v, 2)
  assert_equal 2, t.thread_variable_get(:fmrb_v)
  assert Thread::Mutex.equal?(Mutex)
end

test "Queue and SizedQueue on one thread" do
  q = Thread::Queue.new
  q << 1
  q.push(2)
  assert_equal 2, q.size
  assert_equal 1, q.pop
  assert_equal 2, q.shift
  assert q.empty?
  assert_raise(ThreadError) { q.pop(true) }
  q.close
  assert q.closed?
  assert_equal nil, q.pop
  assert_raise(ClosedQueueError) { q << 3 }
  s = Thread::SizedQueue.new(1)
  s << :a
  assert_equal 1, s.max
  assert_raise(ThreadError) { s.push(:b, true) }
end

test "Monitor and MonitorMixin" do
  m = Monitor.new
  assert_equal 3, m.synchronize { m.synchronize { 3 } }
  assert !m.mon_locked?
  o = Object.new
  o.extend(MonitorMixin)
  assert_equal :ok, o.mon_synchronize { :ok }
  assert_raise(ThreadError) { Monitor.new.exit }
end
