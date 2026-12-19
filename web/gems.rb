# Upstream gems a site carries, pinned in web/gems.json (a version and the
# sha256 of its .gem each). Their sources are never in this repository: they
# are fetched at build time and unpacked into build/gems/NAME-VERSION/.
#
#   ruby web/gems.rb fetch [NAME...]    fetch and unpack (all of the table by default)
#   ruby web/gems.rb list               the table, and which are here already
#
# An entry may name others of the table it needs (a site carrying it carries
# them too: closure). An entry with a url is not a gem but a .tar.gz (Ruby's
# source, for the pure-Ruby standard library the VM lacks: un.rb, optparse
# ...): it is pinned the same way, and only its lib files and licence files
# are taken out of it.
#
# Where NAME-VERSION.gem is looked for, in this order:
#   1. build/gems/cache/                 (what an earlier fetch kept)
#   2. the directories in FMRB_GEM_CACHE (":"-separated: a copy brought in by hand)
#   3. CRuby's own gem caches            (Gem.path/*/cache, when that version is installed)
#   4. https://rubygems.org/downloads/   (skipped with FMRB_GEM_OFFLINE=1)
# Every copy, from wherever, must have the pinned sha256, or the build stops.
# Without the network and with no local copy, it stops and says where to put one.
#
# Only the .gem's data is unpacked (Gem::Package): no extension is built and
# nothing of the gem is run. The licences the gem's metadata declares must be
# those of the table and within ALLOWED (what a site may carry beside its
# licence files); otherwise the build stops.
require "json"
require "digest"
require "fileutils"

module FmrbGems
  ROOT = File.expand_path("..", __dir__)
  TABLE = File.join(ROOT, "web", "gems.json")
  DIR = File.join(ROOT, "build", "gems")
  CACHE = File.join(DIR, "cache")
  SOURCE = "https://rubygems.org/downloads/"
  ALLOWED = %w[MIT BSD-2-Clause BSD-3-Clause Ruby Apache-2.0 ISC].freeze

  class Error < StandardError; end

  module_function

  def table = (@table ||= JSON.parse(File.read(TABLE))["gems"])

  def entry(name)
    table[name] or raise Error, "#{name} is not in web/gems.json (pin a version and its sha256 there)"
  end

  def full_name(name) = "#{name}-#{entry(name)['version']}"

  # The file kept in the cache: NAME-VERSION.gem, or the url's last part
  def file_name(name)
    e = entry(name)
    e["url"] ? File.basename(e["url"]) : "#{full_name(name)}.gem"
  end

  # names and every entry they need, each once, needed ones first
  def closure(names, seen = [])
    names.each do |n|
      next if seen.include?(n)

      closure(Array(entry(n)["needs"]), seen)
      seen << n unless seen.include?(n)
    end
    seen
  end

  def ok?(file, sha) = File.file?(file) && Digest::SHA256.file(file).hexdigest == sha

  # The .gem of NAME with the pinned sha256, in build/gems/cache/.
  def gem_file(name)
    e = entry(name)
    file = file_name(name)
    kept = File.join(CACHE, file)
    return kept if ok?(kept, e["sha256"])

    FileUtils.mkdir_p(CACHE)
    local = ENV["FMRB_GEM_CACHE"].to_s.split(":").reject(&:empty?)
    local += Gem.path.map { |d| File.join(d, "cache") } if defined?(Gem)
    local.each do |d|
      f = File.join(d, file)
      next unless File.file?(f)
      raise Error, "#{f}: not the sha256 of web/gems.json (#{e['sha256']})" unless ok?(f, e["sha256"])

      FileUtils.cp(f, kept)
      return kept
    end
    if ENV["FMRB_GEM_OFFLINE"] == "1"
      raise Error, "#{file}: no local copy (FMRB_GEM_OFFLINE=1). Put it in #{CACHE} or a directory named by FMRB_GEM_CACHE"
    end

    download(e["url"] || (SOURCE + file), kept + ".part")
    unless ok?(kept + ".part", e["sha256"])
      got = Digest::SHA256.file(kept + ".part").hexdigest
      File.delete(kept + ".part")
      raise Error, "#{file} from #{e['url'] ? URI(e['url']).host : 'rubygems.org'} has sha256 #{got}, not the #{e['sha256']} of web/gems.json"
    end
    File.rename(kept + ".part", kept)
    kept
  end

  def download(url, to)
    require "net/http"
    require "uri"
    uri = URI(url)
    3.times do
      res = Net::HTTP.get_response(uri)
      case res
      when Net::HTTPRedirection then uri = URI(res["location"])
      when Net::HTTPSuccess then return File.binwrite(to, res.body)
      else raise Error, "#{url}: #{res.code}"
      end
    end
    raise Error, "#{url}: too many redirects"
  rescue SocketError, SystemCallError, IOError, Timeout::Error, OpenSSL::SSL::SSLError => e
    raise Error, "#{url}: #{e.class}: #{e.message} (offline? put #{File.basename(to, '.part')} in #{CACHE} " \
                 "or a directory named by FMRB_GEM_CACHE)"
  end

  # build/gems/NAME-VERSION: the gem unpacked (fetched when not there yet).
  def dir(name)
    e = entry(name)
    out = File.join(DIR, full_name(name))
    mark = File.join(out, ".fmrb-sha256")
    return out if File.file?(mark) && File.read(mark).strip == e["sha256"]

    return tar_dir(name, out, mark) if e["url"]

    require "rubygems/package"
    pkg = Gem::Package.new(gem_file(name))
    declared = pkg.spec.licenses
    unless declared.sort == e["licenses"].sort
      raise Error, "#{name}: the gem declares #{declared.inspect}, web/gems.json says #{e['licenses'].inspect}"
    end
    bad = declared - ALLOWED
    raise Error, "#{name}: licence #{bad.join(', ')} is not one a site may carry (#{ALLOWED.join(', ')})" unless bad.empty?

    FileUtils.rm_rf(out)
    pkg.extract_files(out)
    e["license_files"].each do |f|
      raise Error, "#{name}: no #{f} in the gem (web/gems.json license_files)" unless File.file?(File.join(out, f))
    end
    File.write(mark, e["sha256"] + "\n")
    out
  end

  # A .tar.gz entry unpacked: its lib files (under TOP/lib/, TOP the one
  # directory the archive holds) and licence files only. Its licences are
  # the table's (an archive declares none), checked against ALLOWED.
  def tar_dir(name, out, mark)
    e = entry(name)
    bad = e["licenses"] - ALLOWED
    raise Error, "#{name}: licence #{bad.join(', ')} is not one a site may carry (#{ALLOWED.join(', ')})" unless bad.empty?

    require "rubygems/package"
    require "zlib"
    want = e["lib"].to_h { |l| ["lib/#{l}", true] }
    e["license_files"].each { |l| want[l] = true }
    FileUtils.rm_rf(out)
    got = []
    Zlib::GzipReader.open(gem_file(name)) do |gz|
      Gem::Package::TarReader.new(gz).each do |ent|
        next unless ent.file?

        rel = ent.full_name.split("/", 2)[1]
        next unless rel && want[rel]

        path = File.join(out, rel)
        FileUtils.mkdir_p(File.dirname(path))
        File.binwrite(path, ent.read)
        got << rel
      end
    end
    missing = want.keys - got
    raise Error, "#{name}: not in #{file_name(name)}: #{missing.join(', ')}" unless missing.empty?

    File.write(mark, e["sha256"] + "\n")
    out
  end

  # [[path under lib/, absolute path]..] of the gem's Ruby
  def lib_files(name)
    d = dir(name)
    Dir.glob("lib/**/*.rb", base: d).sort.map { |rel| [rel, File.join(d, rel)] }
  end

  # [[NAME-VERSION-FILE, absolute path]..] of its licence files
  def license_files(name)
    d = dir(name)
    entry(name)["license_files"].map { |f| ["#{full_name(name)}-#{f}", File.join(d, f)] }
  end
end

if $PROGRAM_NAME == __FILE__
  begin
    case ARGV.shift
    when "fetch"
      (ARGV.empty? ? FmrbGems.table.keys : ARGV).each { |n| puts FmrbGems.dir(n) }
    when "list"
      FmrbGems.table.each do |n, e|
        here = File.file?(File.join(FmrbGems::DIR, FmrbGems.full_name(n), ".fmrb-sha256"))
        puts "#{n} #{e['version']} #{e['licenses'].join('/')}#{here ? ' (here)' : ''}"
      end
    else
      abort "usage: gems.rb fetch [NAME...] | list"
    end
  rescue FmrbGems::Error => e
    abort "gems: #{e.message}"
  end
end
