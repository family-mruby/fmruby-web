# A Sinatra::Base app: routes with params, erb views with a layout, halt,
# redirect, not_found and the exception page.
require "sinatra/base"

class Greeter < Sinatra::Base
  get "/" do
    @title = "Greeter"
    erb :index
  end

  get "/hi/:name" do
    "Hi #{params[:name]}"
  end

  get "/search" do
    "q=#{params['q']} tags=#{params['tags'].inspect}"
  end

  post "/echo" do
    "name=#{params['name']} city=#{params.dig('user', 'city')}"
  end

  get "/json" do
    content_type :json
    JSON.generate("ok" => true, "n" => 3)
  end

  get "/secret" do
    halt 403, "no entry"
  end

  get "/old" do
    redirect to("/hi/redirected")
  end

  post "/old" do
    redirect "/hi/posted"
  end

  get "/boom" do
    raise "boom"
  end

  not_found do
    "nothing at #{request.path_info}"
  end
end
