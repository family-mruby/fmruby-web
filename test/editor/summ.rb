require "json"
d = JSON.parse(File.read(ARGV[0]))
p d["missing_require"]
groups = Hash.new { |h, k| h[k] = [] }
d["fails"].each do |f|
  site = f["bt"].find { |b| !b.include?("run_m.rb") } || f["bt"][0].to_s
  site = site.sub(%r{.*/tools/rpg_editor/}, "").sub(%r{.*/apps/}, "apps/")
  msg = f["msg"].gsub(/\d{3,}/, "N").gsub(%r{/tmp/\S+}, "TMP")[0, 110].gsub("\n", " ")
  groups[[f["class"], msg, site]] << f["line"]
end
groups.sort_by { |k, v| v.min }.each { |(c, m, s), ls| puts "#{ls.uniq.size}x L#{ls.uniq.first(6).join(',')} #{c}: #{m} @ #{s}" }
