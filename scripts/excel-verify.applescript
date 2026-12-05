-- usage: osascript excel-verify.applescript /abs/file.xlsx /abs/out.pdf CODE METRIC MODE
on run argv
	set f to item 1 of argv
	set outPdf to item 2 of argv
	set theCode to item 3 of argv
	set theMetric to item 4 of argv
	set theMode to item 5 of argv
	tell application "Microsoft Excel"
		activate
		set display alerts to false
		open (POSIX file f)
		delay 2
		set wb to active workbook
		set ws to worksheet "Dashboard" of wb
		set value of range "C5" of ws to theCode
		set value of range "C6" of ws to theMetric
		set value of range "C7" of ws to theMode
		calculate
		set res to "F5=" & (value of range "F5" of ws as string) & " | F7=" & (value of range "F7" of ws as string) & " | N6=" & (value of range "N6" of ws as string) & " | P6=" & (value of range "P6" of ws as string) & " | R6=" & (value of range "R6" of ws as string)
		set chartCount to count of chart objects of ws
		set res to res & " | charts=" & chartCount
		try
			set s to series 1 of chart of chart object 1 of ws
			set res to res & " | formula=" & (formula of s)
		on error e
			set res to res & " | formulaErr=" & e
		end try
		try
			set res to res & " | title=" & (caption of chart title of chart of chart object 1 of ws)
		end try
		save as ws filename (POSIX file outPdf as string) file format PDF file format
		close wb saving no
	end tell
	return res
end run
