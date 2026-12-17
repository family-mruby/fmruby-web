
File.open(ENV.fetch("HX_OUT"), "w") do |f|
  f.write(JSON.generate({ "fails" => $hx_fails, "missing_require" => $hx_missing_req, "inproc_err" => $hx_inproc_err, "inproc" => $hx_inproc.tally }))
end
