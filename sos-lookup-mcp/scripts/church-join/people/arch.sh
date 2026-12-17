cd "$CHURCH_DATA/ppl/den"; A="org-directory/1"
for i in 1 2 3 4 5 6 7 8; do curl -sL -m 60 -A $A "https://archden.org/clergy-search/?staff-page-no=$i" -o arch/list$i.html; sleep 2; done
cat arch/list*.html | grep -oP 'clergy_page_name[^>]*><a href="\K[^"]+' | sort -u > arch/urls
while read u; do f=arch/p-$(basename $u).html; [ -s $f ] || { curl -sL -m 40 -A $A "$u" -o $f; sleep 1; }; done < arch/urls; touch arch/done
